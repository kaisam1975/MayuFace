import os
import sys
import shutil
import threading
import tkinter as tk
from tkinter import filedialog
import subprocess
from fastapi import FastAPI, Request
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from typing import Optional
import numpy as np
from PIL import Image
import uvicorn
from deepface import DeepFace

app = FastAPI(title="MayuFace API")

# 掛載靜態資源資料夾 (CSS, JS)
app.mount("/static", StaticFiles(directory="static"), name="static")

# 全域狀態
status_info = {
    "status": "idle",      # "idle", "running", "success", "error", "stopped"
    "progress": 0,        # 0 to 100
    "message": "系統就緒",
    "logs": [],           # 儲存終端機輸出日誌
    "results": [],         # 儲存比對結果列表
    "stop_requested": False
}

# 用於攔截 stdout / stderr 的自訂類別，支援緩衝區以合併輸出片段
class LogCatcher:
    def __init__(self):
        self.original_stdout = sys.stdout
        self.original_stderr = sys.stderr
        self.buffer = ""
        
    def __enter__(self):
        sys.stdout = self
        sys.stderr = self
        return self
        
    def __exit__(self, exc_type, exc_val, exc_tb):
        # 退出前清空緩衝區
        if self.buffer.strip():
            self._append_log(self.buffer.strip())
        sys.stdout = self.original_stdout
        sys.stderr = self.original_stderr
        
    def _append_log(self, text):
        # 寫入全域日誌，限制最大數量避免記憶體溢位
        status_info["logs"].append(text)
        if len(status_info["logs"]) > 1000:
            status_info["logs"].pop(0)
        # 更新最新訊息
        status_info["message"] = text

    def write(self, text):
        self.original_stdout.write(text)
        self.buffer += text
        # 當偵測到換行符號時，將緩衝內容寫入日誌
        if "\n" in self.buffer:
            lines = self.buffer.split("\n")
            for line in lines[:-1]:
                cleaned = line.strip()
                if cleaned:
                    self._append_log(cleaned)
            self.buffer = lines[-1]
            
    def flush(self):
        self.original_stdout.flush()

def get_unique_filename(target_dir, filename):
    """處理檔名衝突，若重複則加上序號"""
    base, ext = os.path.splitext(filename)
    counter = 1
    unique_name = filename
    while os.path.exists(os.path.join(target_dir, unique_name)):
        unique_name = f"{base}_{counter}{ext}"
        counter += 1
    return unique_name

def load_image_as_array(path):
    """用 PIL 讀圖並轉成 BGR numpy array，繞過 DeepFace 的非英文路徑限制"""
    img = Image.open(path).convert("RGB")
    return np.array(img)[:, :, ::-1]  # RGB → BGR

def cosine_dist(a, b):
    a, b = np.array(a), np.array(b)
    denom = np.linalg.norm(a) * np.linalg.norm(b)
    return 1.0 - float(np.dot(a, b) / (denom + 1e-10))


def apply_mosaic(img_bgr: np.ndarray, facial_area: dict, block_size: int = 12) -> np.ndarray:
    """對臉部區域套用馬賽克 (pixelate / 打馬賽克效果)。使用最近鄰縮放實現經典馬賽克。"""
    if not facial_area:
        return img_bgr
    try:
        x = int(facial_area.get("x", 0))
        y = int(facial_area.get("y", 0))
        w = int(facial_area.get("w", 0))
        h = int(facial_area.get("h", 0))

        img_h, img_w = img_bgr.shape[:2]
        x = max(0, min(x, img_w - 1))
        y = max(0, min(y, img_h - 1))
        w = max(1, min(w, img_w - x))
        h = max(1, min(h, img_h - y))

        if w < 6 or h < 6:
            return img_bgr  # 太小不處理

        region = img_bgr[y : y + h, x : x + w]
        if region.size == 0:
            return img_bgr

        # BGR -> RGB -> PIL
        pil_region = Image.fromarray(region[:, :, ::-1])
        # 縮小再放大產生馬賽克塊
        small_w = max(1, w // block_size)
        small_h = max(1, h // block_size)
        small = pil_region.resize((small_w, small_h), Image.NEAREST)
        mosaic_pil = small.resize((w, h), Image.NEAREST)

        mosaic_rgb = np.array(mosaic_pil)
        img_bgr[y : y + h, x : x + w] = mosaic_rgb[:, :, ::-1]
    except Exception:
        pass  # 失敗就原圖返回
    return img_bgr

def run_matching_thread(daughter_img, source_dir, target_dir, model_name, threshold, mode, mosaic: bool = False, mosaic_all_faces: bool = False):
    global status_info
    status_info["status"] = "running"
    status_info["progress"] = 5
    status_info["logs"] = []
    status_info["results"] = []
    status_info["stop_requested"] = False

    os.makedirs(target_dir, exist_ok=True)

    try:
        with LogCatcher() as logger:
            print("==================== [啟動辨識任務] ====================")
            print(f"基準照片: {daughter_img}")
            print(f"來源相簿: {source_dir}")
            mosaic_mode = "所有臉" if mosaic_all_faces else ("目標臉" if mosaic else "無")
            print(f"辨識模型: {model_name}  |  處理模式: {mode}  |  馬賽克: {mosaic_mode}")
            print("正在載入人臉辨識模型...")

            status_info["progress"] = 10

            # 遞迴收集所有來源照片
            IMAGE_EXTS = {'.jpg', '.jpeg', '.png', '.webp', '.bmp'}
            all_source_images = [
                os.path.join(r, f)
                for r, _, files in os.walk(source_dir)
                for f in files
                if os.path.splitext(f)[1].lower() in IMAGE_EXTS
            ]
            print(f"掃描完成，共找到 {len(all_source_images)} 張照片（含子目錄）。")

            if not all_source_images:
                status_info["status"] = "success"
                status_info["progress"] = 100
                print("來源相簿中沒有找到任何照片。")
                return

            # 擷取基準照片特徵向量
            print("正在擷取基準人臉特徵向量...")
            ref_results = DeepFace.represent(
                img_path=load_image_as_array(daughter_img),
                model_name=model_name,
                enforce_detection=False,
                detector_backend="opencv"
            )
            if not ref_results:
                raise ValueError("無法從基準照片擷取人臉特徵，請換一張清晰正面照。")
            ref_emb = np.array(ref_results[0]['embedding'])
            print(f"基準特徵擷取成功（維度: {len(ref_emb)}）。")

            status_info["progress"] = 20

            effective_threshold = threshold if threshold is not None else 0.60
            print(f"比對閾值: {effective_threshold}（距離 <= 此值即視為符合）")

            matched_images_list = []
            total = len(all_source_images)
            min_dist_found = float('inf')
            error_count = 0
            error_samples = []

            stopped = False
            for i, src_img in enumerate(all_source_images):
                if status_info.get("stop_requested"):
                    print("==================== [任務已被使用者中止] ====================")
                    status_info["status"] = "idle"
                    status_info["message"] = "任務已停止"
                    status_info["stop_requested"] = False
                    status_info["results"] = matched_images_list
                    stopped = True
                    break
                status_info["progress"] = 20 + int((i / total) * 65)
                try:
                    src_results = DeepFace.represent(
                        img_path=load_image_as_array(src_img),
                        model_name=model_name,
                        enforce_detection=False,
                        detector_backend="opencv"
                    )
                    if not src_results:
                        continue
                    # 一張照片可能有多張臉，取距離最近的臉，並記錄其臉部區域 (供馬賽克使用)
                    best_dist = float("inf")
                    best_facial_area = None
                    for f in src_results:
                        dist = cosine_dist(ref_emb, np.array(f["embedding"]))
                        if dist < best_dist:
                            best_dist = dist
                            best_facial_area = f.get("facial_area")
                    min_dist_found = min(min_dist_found, best_dist)

                    if best_dist <= effective_threshold:
                        match_pct = round(max(0.0, min(100.0, (1.0 - best_dist) * 100.0)), 1)
                        filename = os.path.basename(src_img)
                        unique_filename = get_unique_filename(target_dir, filename)
                        dest_path = os.path.join(target_dir, unique_filename)

                        n = len(matched_images_list) + 1

                        # 決定要馬賽克的臉框列表
                        areas_to_mosaic = []
                        if mosaic_all_faces:
                            areas_to_mosaic = [f.get("facial_area") for f in src_results if f.get("facial_area")]
                        elif mosaic:
                            if best_facial_area:
                                areas_to_mosaic = [best_facial_area]
                            else:
                                # 備援：取第一張臉
                                try:
                                    face_dets = DeepFace.extract_faces(
                                        img_path=load_image_as_array(src_img),
                                        detector_backend="opencv",
                                        enforce_detection=False
                                    )
                                    if face_dets:
                                        areas_to_mosaic = [face_dets[0].get("facial_area")]
                                except Exception:
                                    pass

                        if areas_to_mosaic:
                            try:
                                img_bgr = load_image_as_array(src_img)
                                for area in areas_to_mosaic:
                                    if area:
                                        img_bgr = apply_mosaic(img_bgr, area)
                                Image.fromarray(img_bgr[:, :, ::-1]).save(dest_path, quality=92)
                                if mode == "move" and os.path.exists(src_img):
                                    os.remove(src_img)
                                mosaic_label = "全部馬賽克" if mosaic_all_faces else "馬賽克"
                                action_str = mosaic_label + ("後移動" if mode == "move" else "後複製")
                            except Exception as mosaic_err:
                                print(f"[WARN] 馬賽克失敗，回退一般處理: {mosaic_err}")
                                if mode == "move":
                                    shutil.move(src_img, dest_path)
                                else:
                                    shutil.copy(src_img, dest_path)
                                action_str = "複製(馬賽克失敗)" if mode == "copy" else "移動(馬賽克失敗)"
                        else:
                            if mode == "move":
                                shutil.move(src_img, dest_path)
                                action_str = "移動"
                            else:
                                shutil.copy(src_img, dest_path)
                                action_str = "複製"

                        print(f"[符合 #{n}] 已{action_str}: {filename}  相似度 {match_pct}%  距離 {best_dist:.4f}")
                        matched_images_list.append({
                            "path": src_img,
                            "filename": unique_filename,
                            "dest_path": dest_path,
                            "distance": round(best_dist, 4),
                            "match_pct": match_pct
                        })
                except Exception as e:
                    error_count += 1
                    if len(error_samples) < 3:
                        error_samples.append(f"{os.path.basename(src_img)}: {type(e).__name__}: {e}")

            if not stopped:
                status_info["results"] = matched_images_list
                status_info["progress"] = 100
                status_info["status"] = "success"
                print("==================== [比對任務完成] ====================")

                if matched_images_list:
                    print(f"共篩選出 {len(matched_images_list)} 張符合照片。")
                else:
                    print("未找到符合條件的照片。")
                    if min_dist_found != float('inf'):
                        print(f"[診斷] 所有照片中最小距離為 {min_dist_found:.4f}，目前閾值 {effective_threshold}。")
                        if min_dist_found > effective_threshold:
                            suggest = round(min(0.99, min_dist_found + 0.05), 2)
                            print(f"建議將閾值調高至 {suggest} 以上再試。")
            else:
                # stopped: results already set in the stop block
                pass

            if error_count:
                print(f"（有 {error_count} 張照片處理失敗略過）")
                for sample in error_samples:
                    print(f"  [略過範例] {sample}")

    except Exception as e:
        status_info["status"] = "error"
        status_info["progress"] = 100
        status_info["stop_requested"] = False
        error_msg = f"[ERROR] 執行過程中發生錯誤: {e}"
        print(error_msg)
        if error_msg not in status_info["logs"]:
            status_info["logs"].append(error_msg)
        status_info["message"] = f"錯誤: {str(e)}"

# Pydantic 請求模型
class SelectPathRequest(BaseModel):
    type: str = "directory"  # "file" or "directory"

class StartTaskRequest(BaseModel):
    daughter_image: str
    source_dir: str
    target_dir: str
    model_name: str = "Facenet"
    threshold: Optional[float] = None
    mode: str = "copy"
    apply_mosaic: bool = False
    mosaic_all_faces: bool = False

class OpenFolderRequest(BaseModel):
    path: str

# 路由：首頁
@app.get("/")
def read_index():
    return FileResponse("templates/index.html")

# API：選擇路徑
@app.post("/api/select-path")
def select_path(payload: SelectPathRequest):
    path_type = payload.type
    # 使用 Event 來等待執行緒完成，而不使用 join 阻塞
    path_event = threading.Event()
    path_result = {"path": ""}

    def worker():
        try:
            root = tk.Tk()
            root.withdraw()
            root.attributes('-topmost', True)
            
            if path_type == "file":
                path = filedialog.askopenfilename(
                    title="選擇基準照片",
                    filetypes=[("圖片檔案", "*.jpg;*.jpeg;*.png;*.webp;*.bmp;*.JPG;*.JPEG;*.PNG;*.WEBP;*.BMP")]
                )
            else:
                path = filedialog.askdirectory(title="選擇資料夾")
            path_result["path"] = path
            root.destroy()
        except Exception as e:
            print(f"Tkinter 視窗開啟失敗: {e}")
        finally:
            path_event.set()

    t = threading.Thread(target=worker)
    t.daemon = True
    t.start()
    
    # 等待最多 60 秒，避免永遠阻塞
    path_event.wait(timeout=60)
    
    return {"path": path_result["path"]}

# API：開始辨識任務
@app.post("/api/start")
def start_task(payload: StartTaskRequest):
    global status_info
    if status_info["status"] == "running":
        return JSONResponse(status_code=400, content={"error": "任務已在執行中"})
        
    daughter_img = payload.daughter_image
    source_dir = payload.source_dir
    target_dir = payload.target_dir
    model_name = payload.model_name
    threshold = payload.threshold
    mode = payload.mode
    mosaic = getattr(payload, "apply_mosaic", False)
    mosaic_all_faces = getattr(payload, "mosaic_all_faces", False)
    
    if not daughter_img or not source_dir or not target_dir:
        return JSONResponse(status_code=400, content={"error": "缺少必要路徑參數"})
    
    # 安全性檢查：確認路徑存在
    if not os.path.exists(daughter_img):
        return JSONResponse(status_code=400, content={"error": "基準照片路徑不存在"})
    if not os.path.isdir(source_dir):
        return JSONResponse(status_code=400, content={"error": "來源相簿路徑無效"})
        
    status_info["stop_requested"] = False
    
    # 開啟背景執行緒
    t = threading.Thread(
        target=run_matching_thread,
        args=(daughter_img, source_dir, target_dir, model_name, threshold, mode, mosaic, mosaic_all_faces)
    )
    t.daemon = True
    t.start()
    
    return {"success": True, "message": "任務已啟動"}

# API：查詢狀態與日誌
@app.get("/api/status")
def get_status():
    return status_info

# API：重設狀態
@app.post("/api/reset")
def reset_status():
    global status_info
    if status_info["status"] == "running":
        return JSONResponse(status_code=400, content={"error": "無法在執行中重設"})
    status_info = {
        "status": "idle",
        "progress": 0,
        "message": "系統就緒",
        "logs": [],
        "results": [],
        "stop_requested": False
    }
    return {"success": True}

# API：停止執行中任務
@app.post("/api/stop")
def stop_task():
    global status_info
    if status_info["status"] == "running":
        status_info["stop_requested"] = True
        status_info["message"] = "正在停止任務..."
        return {"success": True, "message": "停止請求已發送，將在處理完目前照片後停止"}
    return JSONResponse(status_code=400, content={"error": "目前沒有執行中的任務"})

# API：圖片安全代理
@app.get("/api/image")
def get_local_image(path: str):
    if not path:
        return JSONResponse(status_code=400, content={"error": "Missing path parameter"})
    
    # 安全性檢查：標準化路徑並確認為圖檔
    abs_path = os.path.abspath(path)
    if not os.path.exists(abs_path):
        return JSONResponse(status_code=404, content={"error": "Image not found"})
    
    IMAGE_EXTS = {'.jpg', '.jpeg', '.png', '.webp', '.bmp'}
    if os.path.splitext(abs_path)[1].lower() not in IMAGE_EXTS:
        return JSONResponse(status_code=403, content={"error": "Access denied: Not an image file"})
        
    return FileResponse(abs_path)

# API：開啟 Windows 檔案總管
@app.post("/api/open-folder")
def open_folder(payload: OpenFolderRequest):
    path = payload.path
    if not path or not os.path.exists(path):
        return JSONResponse(status_code=404, content={"error": "路徑不存在"})
        
    try:
        abs_path = os.path.abspath(path)
        # 使用 subprocess 替代 os.system 以防止指令隱碼攻擊
        if sys.platform == 'win32':
            if os.path.isfile(abs_path):
                # /select 會開啟資料夾並選取該檔案
                subprocess.run(['explorer', '/select,', abs_path], check=False)
            else:
                os.startfile(abs_path)
        elif sys.platform == 'darwin':
            subprocess.run(['open', abs_path], check=False)
        else:
            subprocess.run(['xdg-open', abs_path], check=False)
        return {"success": True}
    except Exception as e:
        return JSONResponse(status_code=500, content={"error": str(e)})

if __name__ == '__main__':
    # 啟動在本機的 5000 端口
    uvicorn.run(app, host='127.0.0.1', port=5000)

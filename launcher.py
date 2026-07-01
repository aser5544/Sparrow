"""Sparrow Launcher"""
import os
import subprocess
import sys
import time
from pathlib import Path

try:
    import psutil
except ImportError:
    print("[ERROR] psutil 未安装，请运行: pip install psutil")
    input("\n按回车退出...")
    sys.exit(1)


def _find_procs(name_filter: str, cmdline_keywords: list[str] | None = None) -> list:
    result = []
    for proc in psutil.process_iter(["pid", "name", "cmdline", "exe"]):
        try:
            if name_filter not in proc.info["name"]:
                continue
            if cmdline_keywords is None:
                result.append(proc)
                continue
            cmdline = " ".join(proc.info["cmdline"] or [])
            if any(kw in cmdline for kw in cmdline_keywords):
                result.append(proc)
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pass
    return result


def _is_our_electron(proc, project_dir: Path) -> bool:
    try:
        exe = proc.info.get("exe") or ""
        return str(project_dir).lower() in exe.lower()
    except (psutil.NoSuchProcess, psutil.AccessDenied):
        return False


def kill_old_processes(project_dir: Path):
    current_pid = os.getpid()
    killed = []
    for proc in _find_procs("python", ["backend.main", "launcher.py"]):
        if proc.pid == current_pid:
            continue
        try:
            proc.kill()
            killed.append(proc.pid)
        except psutil.NoSuchProcess:
            pass
    for proc in _find_procs("electron"):
        if not _is_our_electron(proc, project_dir):
            continue
        try:
            proc.kill()
            killed.append(proc.pid)
        except psutil.NoSuchProcess:
            pass
    if killed:
        print(f"  [kill] {len(killed)} old process(es): PID {', '.join(map(str, killed))}")
        time.sleep(2)
    else:
        print("  No old processes found.")


def start_app(project_dir: Path) -> bool:
    frontend_dir = project_dir / "frontend"
    electron_exe = frontend_dir / "node_modules" / "electron" / "dist" / "electron.exe"

    if not electron_exe.exists():
        print("[ERROR] Electron not found. Run: cd frontend && npm install")
        return False

    try:
        flags = subprocess.DETACHED_PROCESS
        if hasattr(subprocess, "CREATE_NO_WINDOW"):
            flags |= subprocess.CREATE_NO_WINDOW
        subprocess.Popen(
            [str(electron_exe), "."],
            cwd=str(frontend_dir),
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=flags,
        )
        return True
    except Exception as e:
        print(f"[ERROR] Failed to start Electron: {e}")
        return False


def wait_for_backend(timeout: int = 30) -> bool:
    print(f"  Waiting for backend (up to {timeout}s)...")
    for i in range(timeout):
        time.sleep(1)
        if _find_procs("python", ["backend.main"]):
            print("  [OK] Backend started.")
            return True
        if i % 5 == 4:
            print(f"    ...{i + 1}s")
    return False


def main():
    project_dir = Path(__file__).resolve().parent
    os.chdir(project_dir)

    print("=" * 42)
    print(" Sparrow")
    print("=" * 42)

    print("\n[1/2] Cleaning old processes...")
    kill_old_processes(project_dir)

    print("[2/2] Starting app...")
    if not start_app(project_dir):
        input("\n按回车退出...")
        sys.exit(1)

    if not wait_for_backend():
        print("  [WARN] Backend may still be loading.")
        print("  If the window doesn't appear, check the log.\n")
        input("按回车退出...")
        return

    print("\n[OK] Running.\n")
    # Close this console window on success
    sys.exit(0)


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"\n[ERROR] {e}")
        input("按回车退出...")
        sys.exit(1)

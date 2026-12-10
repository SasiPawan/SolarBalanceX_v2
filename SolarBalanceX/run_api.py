"""Press ▶ Run in VS Code on this file (or `python run_api.py`) to start the JSON API
used by the Liquid Glass frontend (../frontend). It serves http://127.0.0.1:8000
"""
import subprocess
import sys
from pathlib import Path

if __name__ == "__main__":
    here = Path(__file__).resolve().parent
    try:
        import fastapi  # noqa: F401
        import uvicorn  # noqa: F401
    except ImportError:
        print("FastAPI/uvicorn are not installed. Run:  pip install -r requirements.txt")
        sys.exit(1)
    sys.exit(subprocess.call([sys.executable, "-m", "uvicorn", "api:app", "--port", "8000"], cwd=here))

"""Press ▶ Run in VS Code on this file (or `python run_app.py`) to start the dashboard.

It launches Streamlit for app.py and opens it in your browser at http://localhost:8501
"""
import subprocess
import sys
from pathlib import Path

if __name__ == "__main__":
    app = Path(__file__).resolve().parent / "app.py"
    try:
        import streamlit  # noqa: F401
    except ImportError:
        print("Streamlit is not installed. Run:  pip install -r requirements.txt")
        sys.exit(1)
    sys.exit(subprocess.call([sys.executable, "-m", "streamlit", "run", str(app)]))

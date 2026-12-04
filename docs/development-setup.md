# Cross-platform development setup

This guide covers a local development setup for Windows, macOS, and Linux. Run commands from the repository root unless a step says otherwise.

## Prerequisites

| Tool | Expected version | Why it is needed |
|---|---|---|
| Git | Current stable release | Clone the repository |
| Python | **3.13 (64-bit)** | Run the FastAPI backend and its pinned dependencies |
| pip | Bundled with Python; upgrade during setup | Install Python packages |
| Modern browser | Current Chrome, Firefox, Edge, or Safari | Open the dashboard |
| Node.js | 18 or newer (optional) | Run the JavaScript test suite |

Python 3.13 is the version used by the repository's GitHub Actions Python test workflow. The runtime dependencies are pinned in `requirements.txt`; test-only dependencies are in `requirements-dev.txt`. PyTorch publishes platform- and architecture-specific wheels, so use a supported 64-bit Python 3.13 installation.

## 1. Clone the repository

Open PowerShell on Windows, or Terminal on macOS/Linux:

```bash
git clone https://github.com/saurabhwagh01/smart-connectivity-analyser.git
cd smart-connectivity-analyser
```

## 2. Create a virtual environment

Use the command for your operating system.

**Windows (PowerShell)**

```powershell
py -3.13 -m venv .venv
```

**macOS / Linux**

```bash
python3.13 -m venv .venv
```

If the `python3.13` command is not available, install Python 3.13 and ensure its executable is on your PATH. On Windows, the Python launcher command `py -3.13` selects that installed version.

## 3. Install dependencies

Upgrade pip and install the pinned runtime dependencies from the repository root.

**Windows (PowerShell)**

```powershell
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

**macOS / Linux**

```bash
source .venv/bin/activate
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
```

The Windows commands call the virtual environment's Python directly, so PowerShell activation is not required. On macOS/Linux, activating the environment makes the `python` command refer to the virtual environment.

For Python tests, install the additional development dependencies:

**Windows (PowerShell)**

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
```

**macOS / Linux (with the environment activated)**

```bash
python -m pip install -r requirements-dev.txt
```

## 4. Start the FastAPI backend

Keep the terminal in the repository root.

**Windows (PowerShell, without activation)**

```powershell
.\.venv\Scripts\python.exe -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

**macOS / Linux (with the environment activated)**

```bash
python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

The application is served by FastAPI. With the backend running, open these URLs in your browser:

| Page | URL |
|---|---|
| Frontend dashboard | http://127.0.0.1:8000/ |
| Health check | http://127.0.0.1:8000/api/health |
| Interactive API documentation | http://127.0.0.1:8000/docs |
| OpenAPI schema | http://127.0.0.1:8000/openapi.json |

Leave the backend terminal running while using the dashboard. Stop it with `Ctrl+C`.

The frontend can also be served separately during UI development (for example, with VS Code Live Server). Do not open `index.html` directly with a `file://` URL. The frontend's default API base is `http://127.0.0.1:8000/api`; if you use a different backend address, configure `window.API_BASE` before `js/script.js` loads.

### Allow a separate frontend origin (CORS)

By default, the backend allows the dashboard origins `http://127.0.0.1:8000` and `http://localhost:8000`. If you serve the frontend from a separate development server, add that server's exact origin to the `CORS_ALLOWED_ORIGINS` environment variable. For example, VS Code Live Server commonly uses `http://127.0.0.1:5500`; use the origin shown in your browser's address bar (scheme, host, and port), without a path or trailing slash.

Set the variable in the same terminal session from which you start the backend:

**Windows (PowerShell)**

```powershell
$env:CORS_ALLOWED_ORIGINS = "http://127.0.0.1:5500"
.\\.venv\\Scripts\\python.exe -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

**macOS / Linux**

```bash
export CORS_ALLOWED_ORIGINS="http://127.0.0.1:5500"
python -m uvicorn backend.main:app --reload --host 127.0.0.1 --port 8000
```

To allow more than one additional frontend origin, provide a comma-separated list, for example `http://127.0.0.1:5500,http://localhost:5500`. The backend combines these with its two default origins. **Restart the backend after setting or changing this variable**; CORS settings are read when the application starts. If the backend is already running, stop it with `Ctrl+C` and launch it again from the terminal where the variable is set.

## 5. Verify the setup

1. Confirm that `http://127.0.0.1:8000/api/health` returns a successful response.
2. Open `http://127.0.0.1:8000/` and check that the dashboard loads.
3. Open the browser developer console and the backend terminal if the dashboard cannot reach the API.
4. Run the Python tests after installing `requirements-dev.txt`:

   ```bash
   python -m pytest
   ```

   On Windows without activation, use `.\.venv\Scripts\python.exe -m pytest`.

5. If you want to run the JavaScript tests, install Node.js 18 or newer and run:

   ```bash
   npm test
   ```

The project uses Node's built-in test runner; the frontend libraries themselves are loaded from CDN URLs and are not installed with npm.

## Troubleshooting

### Port 8000 is already in use

Stop the process that owns port 8000, then restart Uvicorn.

**Windows (PowerShell)**

```powershell
netstat -ano | findstr :8000
```

The final column is the process ID (PID). Identify the process before stopping it. If it is safe to stop:

```powershell
taskkill /PID <PID> /F
```

**macOS / Linux**

```bash
lsof -nP -iTCP:8000 -sTCP:LISTEN
```

Identify the process and stop it only if you own it and it is safe to terminate:

```bash
kill <PID>
```

Alternatively, start Uvicorn on another port, for example `--port 8001`. When using a separate frontend server, update `window.API_BASE` to `http://127.0.0.1:8001/api` before the frontend script loads. Use the same port in the browser URL when opening the FastAPI-served frontend.

### PowerShell blocks virtual-environment activation

This guide's Windows commands invoke `.venv\Scripts\python.exe` directly and do not require activation. If you prefer activation, you can allow it for the current PowerShell process only:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\.venv\Scripts\Activate.ps1
```

This process-scoped setting is temporary. Follow your organization's device policy on managed computers.

### Python or pip is not found

- Confirm that Python 3.13 (64-bit) is installed.
- On Windows, try `py -3.13 --version`; on macOS/Linux, try `python3.13 --version`.
- Reopen the terminal after installing Python so PATH changes are picked up.
- Use `python -m pip` (or the virtual environment's Python executable) rather than relying on a standalone `pip` command.

### A Python dependency is missing

- Confirm that the virtual environment is active, or use its Python executable explicitly.
- From the repository root, rerun `python -m pip install -r requirements.txt`.
- For test imports such as pytest, install `requirements-dev.txt` as well.
- Do not install packages globally just to work around a virtual-environment issue.

### PyTorch installation fails

PyTorch wheels depend on the operating system, CPU architecture, and Python version. Confirm that you are using 64-bit Python 3.13 and consult the official [PyTorch installation selector](https://pytorch.org/get-started/locally/) for a compatible installation. Do not silently replace the project's pinned dependencies; discuss any required dependency change with the maintainers.

### The dashboard opens but cannot reach the API

- Keep the FastAPI process running and check its terminal for errors.
- Confirm that the API health URL responds at the same host and port configured in `window.API_BASE`.
- Use `http://127.0.0.1` consistently rather than mixing `localhost`, a LAN address, and `127.0.0.1`.
- Do not open the page through `file://`; use the FastAPI root route or a local HTTP development server.
- If the frontend is served from a different origin, check the browser console for network or CORS errors and use the project's supported API configuration.

### Permission or database errors

- Run the project from a directory where your account has read/write access.
- Do not run the terminal as Administrator or use `sudo` as a routine fix.
- The backend creates `network_history.db` in the project root. Ensure the project directory is writable and that the database is not locked by another running instance.
- If a permission error persists, check the directory/file ownership and permissions for your own checkout; avoid changing permissions on system directories.

### Network probes or optional browser features do not work

- Live diagnostics require network access; firewalls, VPNs, endpoint security, or network policy may block ICMP or outbound connections. The backend may use its documented TCP fallback when ICMP is unavailable.
- Browser geolocation requires user permission and a secure context (localhost is supported).
- CDN-hosted frontend libraries and map tiles require internet access. A blocked CDN can affect charts or maps without preventing the backend health endpoint from responding.

## Related project documentation

- [README](../README.md)
- [Contributing guide](../CONTRIBUTING.md)
- [Python runtime dependencies](../requirements.txt)
- [Python development dependencies](../requirements-dev.txt)

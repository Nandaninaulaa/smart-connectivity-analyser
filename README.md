# Smart Internet Connectivity Analyser

A browser-based dashboard and FastAPI service for measuring internet connectivity, inspecting network diagnostics, tracking historical performance, and exploring experimental prediction and anomaly-analysis models.

- **Live application:** https://smart-connectivity-analyser.onrender.com/
- **Source repository:** https://github.com/saurabhwagh01/smart-connectivity-analyser
- **Contributing:** [CONTRIBUTING.md](CONTRIBUTING.md)
- **Diagnostic progress contract:** [docs/diagnostic-progress.md](docs/diagnostic-progress.md)
- **Diagnostic JSON export notes:** [docs/diagnostic-json-export.md](docs/diagnostic-json-export.md)
- **Model benchmark notes:** [docs/model-benchmark.md](docs/model-benchmark.md)

## What the application does

The project combines a static web dashboard with a Python API. The browser runs download and upload speed measurements, renders the dashboard and charts, and requests backend diagnostics. The FastAPI service runs server-side checks, validates and stores measurement records in SQLite, and exposes history and model-analysis endpoints.

### Connectivity diagnostics

- Measures download and upload throughput in the browser using the Cloudflare speed-test service.
- Measures latency, jitter, and packet loss using backend probes. When ICMP ping cannot be used, the backend can fall back to timed TCP connection probes; the response identifies the measurement method.
- Checks backend-host DNS resolution and outbound IPv4/IPv6 reachability.
- Supports automatic network routing and, where the operating system and interface binding support it, selection of a connected network interface.
- Offers **quick**, **detailed**, and **stability** diagnostic profiles.
- Streams diagnostic stage updates to the dashboard using Server-Sent Events (SSE).
- Represents failed or unavailable measurements as unavailable (null/failed status), rather than inventing a successful zero measurement.
- Shows a measurement that could not be obtained (missing, failed, negative, out of range or not a number) as "Unavailable" and stores it as `null`. It is never turned into `0` and is left out of session averages, peak speed and the history chart, while a real measured `0` stays `0`. After a live test in which some measurements failed, the dashboard lists them (for example "Could not measure ping and jitter.").

### History and dashboard

- Saves validated network-test records in a local SQLite database.
- Displays historical measurements and performance charts, with date, range, score, and pagination filters.
- Supports configurable history retention from 1 to 3,650 days, or null to keep records indefinitely.
- Supports deleting selected history records or clearing all local history.
- Performs expired-history cleanup in bounded batches and continues cleanup in background passes when a backlog remains.
- Includes connectivity scoring, application-readiness estimates, and a location map using Leaflet and OpenStreetMap tiles.

### AI and forecasting

- Provides a HistGradientBoosting-based connectivity prediction component.
- Provides a Transformer Autoencoder-based anomaly detector with optional validation-based threshold calibration.
- Provides a multi-horizon connectivity forecast for supported metrics (default horizons: 1h, 6h, and 24h).
- Exposes model readiness and diagnostic metadata through the AI status endpoint.

**Important limitations:** AI prediction and anomaly detection are experimental and depend on the quality, completeness, and volume of locally collected history. Anomaly detection is not a security or fault diagnosis guarantee and has not been fully validated against a comprehensive labelled dataset. Forecasts are estimates, not guarantees. Model endpoints may return an unavailable response when model artifacts or sufficient complete records are missing.

### Browser experience and accessibility

The dashboard is responsive and includes labelled controls, keyboard-operable interactive elements, visible focus styles, semantic headings, accessible chart descriptions, and live status announcements. Location detection is user-initiated and depends on browser geolocation support and permission. Browser geolocation generally requires HTTPS or localhost. Saved map points use browser storage; storage restrictions can disable that optional capability without disabling the API diagnostics.

## What is not currently exposed as a feature

The current application does **not** provide user-configurable network-quality alert thresholds or a configurable automatic retry policy for transient probes. Do not interpret the anomaly detector's model threshold as a user-facing connectivity alert threshold. The backend's TCP fallback is a different probe method, not a retry policy.

## Technology stack

| Area | Current implementation |
|---|---|
| Frontend | HTML, CSS, vanilla JavaScript |
| Styling and icons | Tailwind CSS CDN, custom CSS, Font Awesome |
| Charts | Chart.js |
| Map | Leaflet 1.9.4 and OpenStreetMap tiles |
| Backend API | Python, FastAPI, Pydantic, Uvicorn |
| Persistence | SQLite |
| Network/interface utilities | Python standard library and psutil |
| Machine learning | NumPy, scikit-learn, PyTorch |
| Python tests | pytest and the httpx2 test dependency |
| JavaScript tests | Node.js built-in test runner |
| Browser tests | Playwright with Chromium (installed separately) |

Frontend libraries are loaded from their CDN URLs in index.html; they are not installed through npm. Python dependencies are pinned in requirements.txt, with test dependencies in requirements-dev.txt.

## Architecture

~~~mermaid
flowchart TD
    Browser["Browser dashboard<br/>HTML, CSS, JavaScript"]
    UI["Charts, history, map,<br/>diagnostic progress"]
    API["FastAPI application"]
    Probe["Network probes<br/>ping / TCP fallback / DNS / IPv4 / IPv6"]
    DB[("SQLite history<br/>and retention settings")]
    AI["Prediction and<br/>anomaly models"]
    Forecast["Connectivity forecast"]

    Browser --> UI
    UI <--> API
    API --> Probe
    API <--> DB
    API --> AI
    API --> Forecast
~~~

The frontend is served as a static page (for example, through VS Code Live Server) or by the FastAPI root route. API requests use the configured API base URL. The backend serves its static CSS and JavaScript assets when the application is opened through the API root.

## Project structure

~~~text
smart-connectivity-analyser/
├── backend/
│   ├── main.py                  # FastAPI routes, diagnostics and history API
│   ├── diagnostic_profiles.py   # Validated diagnostic profile definitions
│   ├── dns_check.py             # Backend DNS diagnostic
│   ├── protocol_diagnostics.py  # IPv4/IPv6 reachability checks
│   ├── forecasting.py           # Multi-horizon forecast calculations
│   ├── ai_engine.py             # Prediction/anomaly model components
│   ├── final_predictor.py        # Connectivity prediction lifecycle
│   ├── anomaly_calibration.py   # Model threshold calibration support
│   ├── calibrate_anomaly.py     # Calibration command-line tool
│   └── models/                  # Model and scaler artifacts
├── css/
│   └── style.css
├── docs/
│   ├── diagnostic-json-export.md
│   ├── diagnostic-progress.md
│   └── model-benchmark.md
├── js/
│   ├── connectivity-score.js
│   ├── metrics.js
│   ├── network-status.js
│   └── script.js
├── tests/                       # Python, Node.js and browser tests
├── index.html
├── package.json
├── requirements.txt
├── requirements-dev.txt
├── README.md
└── CONTRIBUTING.md
~~~

The SQLite database (network_history.db) is created in the project root when the backend initializes. It is runtime data and should not be committed.

## Requirements

- Python version compatible with the pinned packages in requirements.txt.
- pip.
- Node.js 18 or newer for JavaScript tests.
- A modern browser.
- Git.
- A network connection for live network probes, CDN assets, map tiles, and browser speed tests.

PyTorch wheels vary by operating system, architecture, and Python version. If installation fails, use a Python environment supported by the pinned PyTorch release and consult the official PyTorch installation instructions.

## Run locally

### 1. Clone the repository

~~~bash
git clone https://github.com/saurabhwagh01/smart-connectivity-analyser.git
cd smart-connectivity-analyser
~~~

### 2. Create and activate a virtual environment

**Windows PowerShell**

~~~powershell
python -m venv .venv
.\\.venv\\Scripts\\Activate.ps1
~~~

If PowerShell prevents activation, call the environment's interpreter directly (shown in the next steps).

**macOS / Linux**

~~~bash
python3 -m venv .venv
source .venv/bin/activate
~~~

### 3. Install Python dependencies

From the repository root:

~~~bash
python -m pip install --upgrade pip
python -m pip install -r requirements.txt
~~~

If the environment is not activated on Windows:

~~~powershell
.\\.venv\\Scripts\\python.exe -m pip install -r requirements.txt
~~~

### 4. Start the API

~~~bash
python -m uvicorn backend.main:app --reload
~~~

On Windows without activation:

~~~powershell
.\\.venv\\Scripts\\python.exe -m uvicorn backend.main:app --reload
~~~

The API is available at:

- Application/API root: http://127.0.0.1:8000/
- Health: http://127.0.0.1:8000/api/health
- Interactive OpenAPI docs: http://127.0.0.1:8000/docs
- OpenAPI schema: http://127.0.0.1:8000/openapi.json

### 5. Open the frontend

For local frontend development, serve index.html from the repository root with VS Code Live Server or another static HTTP server. Keep the API running in the other terminal.

By default, the frontend uses:

~~~text
http://127.0.0.1:8000/api
~~~

If the API is hosted elsewhere, define window.API_BASE before js/script.js is loaded. Do not open the page using a file:// URL; use a local HTTP server. Geolocation permission requires a secure context (normally HTTPS or localhost).

## API reference

The interactive API documentation at /docs is the source of truth for request and response schemas. The following table summarises the main routes currently registered in backend/main.py.

| Method | Endpoint | Behaviour |
|---|---|---|
| GET | /api/health | Basic service health response. |
| GET | /api/health/live | Liveness check for the API process. |
| GET | /api/health/ready | Readiness check for the required SQLite history database; may return 503 when it is unavailable. |
| GET | /api/ping | Runs the backend ping diagnostic. |
| GET | /api/network-interfaces | Lists supported network interfaces without exposing IP or hardware addresses. |
| GET | /api/dns-check | Checks DNS resolution from the backend host, not the user's browser device. |
| GET | /api/network-protocols | Checks outbound IPv4 and IPv6 reachability from the backend host. |
| GET | /api/diagnostic-profiles | Returns the available diagnostic profile definitions. |
| GET | /api/network-quality | Runs a network-quality diagnostic; accepts optional profile and interface query parameters. |
| GET | /api/network-quality/stream | Streams diagnostic progress as Server-Sent Events; accepts optional profile. |
| POST | /api/network-test | Validates and stores a measurement record. |
| GET | /api/network-history | Returns saved history; supports range/date/score filters and optional pagination. |
| GET | /api/network-history/retention | Reads the configured retention period. |
| PUT | /api/network-history/retention | Sets retention to 1–3,650 days or null (keep indefinitely); starts bounded cleanup when needed. |
| DELETE | /api/network-history/selected | Deletes the supplied record IDs. |
| DELETE | /api/network-history | Deletes all local history records. |
| GET | /api/ai/status | Reports AI model availability and status metadata. |
| GET | /api/ai/prediction | Returns an estimated connectivity score when the prediction model is ready. |
| GET | /api/ai/anomaly | Evaluates the latest eligible record with the anomaly detector. |
| GET | /api/ai/analyze | Returns combined prediction/anomaly results and component-level errors. |
| GET | /api/predict/forecast | Returns metric forecasts; accepts optional comma-separated horizons such as 1h,6h,24h. |

### Diagnostic profiles and measurement behaviour

The available profiles are served by GET /api/diagnostic-profiles:

| Profile | Checks | Approximate duration |
|---|---|---:|
| quick | Ping and packet loss | 5 seconds |
| detailed | Ping, jitter, packet loss, browser download and upload | 40 seconds |
| stability | Ping, jitter and packet loss over a longer probe run | 45 seconds |

Without a profile, /api/network-quality retains its default backend ping behaviour. The optional interface parameter selects a connected interface where the platform supports binding the ping command (Linux and macOS); otherwise use interface=auto. The browser measures download/upload throughput separately.

The backend prefers ICMP ping when available. If the ping command is unavailable or cannot run, it uses TCP connection probes to 1.1.1.1:443. TCP connection failures are not the same measurement as ICMP packet loss; the response's method field identifies the probe type. If every probe fails, the API reports that the measurement could not be made rather than presenting a fabricated 100% loss result.

Profile results include per-check status and a measurement timestamp. Failed checks carry null values. The SSE endpoint reports progress events while a diagnostic is running. See [docs/diagnostic-progress.md](docs/diagnostic-progress.md) for the event contract and fallback behaviour.

### Network history and retention

GET /api/network-history supports:

- range for the built-in time windows or all;
- start_date and end_date for UTC calendar-day filtering;
- min_score and max_score;
- limit (up to 500) and offset for paginated responses.

Without pagination parameters, the endpoint keeps the existing list response. With limit or offset, it returns data and pagination metadata.

Retention is stored in the SQLite settings table. A null retention period disables automatic expiry. A configured period must be between 1 and 3,650 days. Expired rows are excluded from history reads immediately and physically removed in bounded cleanup batches. Deletion is permanent for the local database; it does not remove exported files or external copies.

POST /api/network-test requires at least one measurement. Supported measurements may be null when unavailable; numeric values must be finite and within their documented ranges. Latitude and longitude must be supplied together when present. Timestamps are normalised to UTC for storage and history filtering.

## Configuration and operational notes

- **API base URL:** set window.API_BASE before js/script.js when the API is not at http://127.0.0.1:8000/api.
- **History retention:** configure it from the dashboard's history controls or with PUT /api/network-history/retention.
- **Network interface:** choose Automatic (system default) or a currently connected interface when interface selection is supported by the host platform.
- **Location:** the user must explicitly request location detection and grant browser permission. Location availability depends on browser support and secure-context rules.
- **AI artifacts:** model files are stored under backend/models/. AI endpoints report unavailable status when required artifacts or eligible data are missing.
- **Anomaly calibration:** python backend/calibrate_anomaly.py generates a calibration report without replacing active artifacts. Add --save to publish a new model/scaler/calibration artifact set. Label-based precision/recall/F1 metrics require a supplied labels file; see the script's help and [docs/model-benchmark.md](docs/model-benchmark.md).

## Testing and verification

Install development dependencies first:

~~~bash
python -m pip install -r requirements-dev.txt
~~~

### Python backend tests

Run the Python suite from the repository root:

~~~bash
python -m pytest tests
~~~

Run a focused test file:

~~~bash
python -m pytest tests/test_network_history_retention.py
~~~

The Python suite includes backend API, validation, history, diagnostics, forecasting, and AI-related tests. Node.js must also be installed for tests that invoke JavaScript checks.

### JavaScript unit tests

Node.js 18 or newer is required. The tests use Node's built-in test runner:

~~~bash
npm test
~~~

Run one test directly:

~~~bash
node --test tests/network-interface-selection.test.js
~~~

### Browser tests

The browser test script uses Playwright. Install it and Chromium locally (Playwright is not a runtime dependency in package.json):

~~~bash
npm install --no-save playwright
npx playwright install chromium
npm run test:browser
~~~

On Linux systems missing browser libraries:

~~~bash
npx playwright install --with-deps chromium
~~~

### Manual checks

When changing the dashboard or diagnostics, also verify the affected flow in a browser, inspect the browser console and backend logs, and check that unavailable measurements remain visibly unavailable. Browser automation does not replace manual checks of real permission prompts, external network conditions, or live third-party tile services.

## Known limitations

- Download/upload measurements run in the browser, while ping, DNS, and protocol reachability checks run from the backend host. These do not necessarily describe the same network path or device.
- Selecting a specific network interface is platform-dependent; automatic routing remains available.
- Geolocation and saved map points depend on browser permissions, secure-context support, and browser storage availability.
- Map rendering depends on Leaflet assets and the external OpenStreetMap tile service being reachable.
- AI predictions and anomaly scores are experimental and data-dependent. They should not be treated as guaranteed forecasts or definitive incident classifications.
- The connectivity forecast is a statistical trend estimate based on stored observations, not a network-provider guarantee.
- There is no user-configurable connectivity alert-threshold setting or automatic transient-probe retry policy in the current implementation.

## Contributing

Contributions are welcome. Before opening a pull request:

1. Read [CONTRIBUTING.md](CONTRIBUTING.md).
2. Check the [open issues](https://github.com/saurabhwagh01/smart-connectivity-analyser/issues) and avoid duplicating existing work.
3. Follow the issue assignment process described in the contribution guide.
4. Keep changes focused and update tests and documentation when behaviour changes.
5. Run the relevant Python, JavaScript, and browser tests.
6. Describe the change and include the test commands and results in the pull request.

Never commit API keys, passwords, tokens, private data, local databases, or unrelated generated artifacts.

## License

Check the repository for a LICENSE file before reusing or redistributing this project. If no license file is present, do not assume that the repository grants permission to reuse or redistribute the code.

## Project Lead

**Saurabh Wagh** · [GitHub](https://github.com/saurabhwagh01)

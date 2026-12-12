// Package server wires boxd's HTTP routers for the exec service (:1337),
// the window service (:1339), and fork instances (:14000+N).
package server

import (
	"context"
	"net/http"
	"os"
	"runtime"
	"strconv"
	"strings"

	"rokbot.dev/boxd/internal/execsvc"
	"rokbot.dev/boxd/internal/filesvc"
	"rokbot.dev/boxd/internal/gui"
	"rokbot.dev/boxd/internal/httpx"
	"rokbot.dev/boxd/internal/pathguard"
)

const ProtocolVersion = "rokbot-box/v1"

// ForkSummary describes the fork info exposed in /health and /v1/forks.
type ForkSummary struct {
	ID          int     `json:"id"`
	Name        string  `json:"name,omitempty"`
	Port        int     `json:"port"`
	Display     *string `json:"display"`
	VNCToken    *string `json:"vncToken"`
	Cwd         string  `json:"cwd"`
	GUI         bool    `json:"gui"`
	CreatedAtMs int64   `json:"createdAtMs"`
}

// ForkManager is implemented by forksvc.Manager.
type ForkManager interface {
	HandleCreate(w http.ResponseWriter, r *http.Request) error
	HandleList(w http.ResponseWriter, r *http.Request) error
	HandleGet(w http.ResponseWriter, r *http.Request, id int) error
	HandleDelete(w http.ResponseWriter, r *http.Request, id int) error
	Stats() (basePort, maxForks, active int)
}

// HealthMeta carries static daemon metadata returned on authenticated /health.
type HealthMeta struct {
	Version     string
	StartedAtMs int64
	ExecPort    int
	WindowPort  int
	VNCPort     int
	DesktopPort int
	VNCToken    string
	MainDisplay string
	Fork        *ForkHealthInfo
}

// ForkHealthInfo is populated on /health responses from a fork port.
type ForkHealthInfo struct {
	ID      int    `json:"id"`
	Port    int    `json:"port"`
	Display string `json:"display,omitempty"`
}

// Deps groups the services mounted into a router.
type Deps struct {
	Token  string
	Meta   HealthMeta
	Guard  *pathguard.Guard
	Exec   *execsvc.Service
	Files  *filesvc.Service
	Window *gui.Service
	Forks  ForkManager
}

// NewExecHandler returns the authenticated HTTP handler for the exec port (:1337).
func NewExecHandler(d Deps) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", httpx.Wrap(healthHandler(d)))
	mountExecAndFiles(mux, d)
	if d.Forks != nil {
		mux.HandleFunc("/v1/forks", httpx.Wrap(func(w http.ResponseWriter, r *http.Request) error {
			switch r.Method {
			case http.MethodPost:
				return d.Forks.HandleCreate(w, r)
			case http.MethodGet:
				return d.Forks.HandleList(w, r)
			default:
				return httpx.Errorf(http.StatusMethodNotAllowed, httpx.CodeMethodNotAllowed, "GET or POST required")
			}
		}))
		mux.HandleFunc("/v1/forks/", httpx.Wrap(func(w http.ResponseWriter, r *http.Request) error {
			rawID := strings.TrimPrefix(r.URL.Path, "/v1/forks/")
			if rawID == "" || strings.Contains(rawID, "/") {
				return httpx.NotFound("unknown fork route")
			}
			id, err := strconv.Atoi(rawID)
			if err != nil || id <= 0 {
				return httpx.BadRequest("invalid fork id %q", rawID)
			}
			switch r.Method {
			case http.MethodGet:
				return d.Forks.HandleGet(w, r, id)
			case http.MethodDelete:
				return d.Forks.HandleDelete(w, r, id)
			default:
				return httpx.Errorf(http.StatusMethodNotAllowed, httpx.CodeMethodNotAllowed, "GET or DELETE required")
			}
		}))
	}
	mux.HandleFunc("/", jsonNotFound)
	return httpx.RequireAuth(d.Token, mux)
}

// NewWindowHandler returns the authenticated HTTP handler for the window port (:1339).
func NewWindowHandler(d Deps) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", httpx.Wrap(healthHandler(d)))
	mountWindow(mux, d.Window)
	mux.HandleFunc("/", jsonNotFound)
	return httpx.RequireAuth(d.Token, mux)
}

// NewForkHandler returns the authenticated HTTP handler for a fork port (14000+N).
func NewForkHandler(d Deps) http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("/health", httpx.Wrap(healthHandler(d)))
	mountExecAndFiles(mux, d)
	mountWindow(mux, d.Window)
	mux.HandleFunc("/", jsonNotFound)
	return httpx.RequireAuth(d.Token, mux)
}

func mountExecAndFiles(mux *http.ServeMux, d Deps) {
	mux.HandleFunc("/v1/exec", httpx.Wrap(func(w http.ResponseWriter, r *http.Request) error {
		switch r.Method {
		case http.MethodPost:
			return d.Exec.HandleExec(w, r)
		case http.MethodGet:
			return d.Exec.HandleList(w, r)
		default:
			return httpx.Errorf(http.StatusMethodNotAllowed, httpx.CodeMethodNotAllowed, "GET or POST required")
		}
	}))
	mux.HandleFunc("/v1/exec/stream", httpx.Wrap(d.Exec.HandleStream))
	mux.HandleFunc("/v1/exec/", httpx.Wrap(func(w http.ResponseWriter, r *http.Request) error {
		rest := strings.TrimPrefix(r.URL.Path, "/v1/exec/")
		id, action, ok := strings.Cut(rest, "/")
		if !ok || id == "" {
			return httpx.NotFound("unknown exec route")
		}
		switch action {
		case "cancel":
			return d.Exec.HandleCancel(w, r, id)
		case "stdin":
			return d.Exec.HandleStdin(w, r, id)
		default:
			return httpx.NotFound("unknown exec action %q", action)
		}
	}))

	mux.HandleFunc("/v1/files/stat", httpx.Wrap(d.Files.HandleStat))
	mux.HandleFunc("/v1/files/list", httpx.Wrap(d.Files.HandleList))
	mux.HandleFunc("/v1/files/read", httpx.Wrap(d.Files.HandleRead))
	mux.HandleFunc("/v1/files/write", httpx.Wrap(d.Files.HandleWrite))
	mux.HandleFunc("/v1/files/mkdir", httpx.Wrap(d.Files.HandleMkdir))
	mux.HandleFunc("/v1/files/remove", httpx.Wrap(d.Files.HandleRemove))
	mux.HandleFunc("/v1/files/move", httpx.Wrap(d.Files.HandleMove))
}

func mountWindow(mux *http.ServeMux, ws *gui.Service) {
	mux.HandleFunc("/v1/screen", httpx.Wrap(ws.HandleScreen))
	mux.HandleFunc("/v1/screenshot", httpx.Wrap(ws.HandleScreenshot))
	mux.HandleFunc("/v1/cursor", httpx.Wrap(ws.HandleCursor))
	mux.HandleFunc("/v1/mouse/move", httpx.Wrap(ws.HandleMouseMove))
	mux.HandleFunc("/v1/mouse/click", httpx.Wrap(func(w http.ResponseWriter, r *http.Request) error {
		return ws.HandleMouseClick(w, r, false)
	}))
	mux.HandleFunc("/v1/mouse/double", httpx.Wrap(func(w http.ResponseWriter, r *http.Request) error {
		return ws.HandleMouseClick(w, r, true)
	}))
	mux.HandleFunc("/v1/mouse/down", httpx.Wrap(func(w http.ResponseWriter, r *http.Request) error {
		return ws.HandleMouseButton(w, r, true)
	}))
	mux.HandleFunc("/v1/mouse/up", httpx.Wrap(func(w http.ResponseWriter, r *http.Request) error {
		return ws.HandleMouseButton(w, r, false)
	}))
	mux.HandleFunc("/v1/mouse/drag", httpx.Wrap(ws.HandleMouseDrag))
	mux.HandleFunc("/v1/mouse/scroll", httpx.Wrap(ws.HandleMouseScroll))
	mux.HandleFunc("/v1/keyboard/key", httpx.Wrap(ws.HandleKey))
	mux.HandleFunc("/v1/keyboard/type", httpx.Wrap(ws.HandleType))
	mux.HandleFunc("/v1/windows", httpx.Wrap(ws.HandleWindows))
	mux.HandleFunc("/v1/windows/", httpx.Wrap(func(w http.ResponseWriter, r *http.Request) error {
		rest := strings.TrimPrefix(r.URL.Path, "/v1/windows/")
		id, action, ok := strings.Cut(rest, "/")
		if !ok || action != "focus" {
			return httpx.NotFound("unknown window route")
		}
		return ws.HandleFocusWindow(w, r, id)
	}))
}

func healthHandler(d Deps) httpx.Handler {
	return func(w http.ResponseWriter, r *http.Request) error {
		if r.Method != http.MethodGet {
			return httpx.Errorf(http.StatusMethodNotAllowed, httpx.CodeMethodNotAllowed, "GET required")
		}
		if !httpx.Authorized(r, d.Token) {
			httpx.WriteJSON(w, http.StatusOK, map[string]any{
				"protocol": ProtocolVersion,
				"ready":    true,
			})
			return nil
		}
		host, _ := os.Hostname()
		backendName := "none"
		display := d.Meta.MainDisplay
		winAvail := false
		if d.Window != nil && d.Window.Backend != nil {
			backendName = d.Window.Backend.Name()
			display = d.Window.Backend.Display()
			winAvail = d.Window.Available(context.Background())
		}
		services := map[string]any{
			"exec": map[string]any{"port": d.Meta.ExecPort},
			"window": map[string]any{
				"port":      d.Meta.WindowPort,
				"available": winAvail,
				"backend":   backendName,
				"display":   display,
			},
			"vnc": map[string]any{
				"port":        d.Meta.VNCPort,
				"desktopPort": d.Meta.DesktopPort,
				"display":     display,
				"token":       d.Meta.VNCToken,
			},
		}
		if d.Forks != nil {
			base, maxF, active := d.Forks.Stats()
			services["forks"] = map[string]any{
				"basePort": base,
				"max":      maxF,
				"active":   active,
			}
		}
		httpx.WriteJSON(w, http.StatusOK, map[string]any{
			"protocol":    ProtocolVersion,
			"ready":       true,
			"version":     d.Meta.Version,
			"os":          runtime.GOOS,
			"arch":        runtime.GOARCH,
			"hostname":    host,
			"startedAtMs": d.Meta.StartedAtMs,
			"fork":        d.Meta.Fork,
			"services":    services,
			"limits": map[string]any{
				"maxOutputBytes": execsvc.MaxOutputBytesLimit,
				"maxTimeoutMs":   execsvc.MaxTimeoutMs,
				"maxChunkBytes":  filesvc.MaxChunkBytes,
			},
			"fsRoots": d.Guard.Roots(),
		})
		return nil
	}
}

func jsonNotFound(w http.ResponseWriter, r *http.Request) {
	httpx.WriteError(w, httpx.NotFound("unknown route %s %s", r.Method, r.URL.Path))
}

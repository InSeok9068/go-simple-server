package middleware

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	resources "simple-server"
	"testing"
	"testing/synctest"
	"time"

	"github.com/labstack/echo/v4"
)

func TestIsStaticResourceRequest(t *testing.T) {
	e := newRateLimitTestServer(t)
	e.GET("/static/status", func(c echo.Context) error { return c.NoContent(http.StatusNoContent) })

	for _, tc := range []struct {
		method, target, route string
		static                bool
	}{
		{http.MethodGet, "/static/deario.js?v=1", "/static*", true},
		{http.MethodHead, "/static/deario.js", "/static*", true},
		{http.MethodGet, "/shared/static/firebase_auth.js", "/shared/static*", true},
		{http.MethodHead, "/favicon.ico", "/favicon.ico", true},
		{http.MethodGet, "/manifest.json?v=1", "/manifest.json*", true},
		{http.MethodGet, "/firebase-messaging-sw.js", "/firebase-messaging-sw.js*", true},
		{http.MethodGet, "/static/status", "/static/status", false},
		{http.MethodGet, "/static-api", "/static*", false},
		{http.MethodGet, "/static%2Fdeario.js", "/static*", false},
		{http.MethodGet, "/shared/static-api", "/shared/static*", false},
		{http.MethodGet, "/manifest.json.bak", "/manifest.json*", false},
		{http.MethodGet, "/firebase-messaging-sw.js/extra", "/firebase-messaging-sw.js*", false},
		{http.MethodGet, "/favicon.ico.bak", "", false},
		{http.MethodGet, "/service-worker.js", "", false},
		{http.MethodPost, "/static/deario.js", "/static*", false},
		{http.MethodOptions, "/manifest.json", "/manifest.json*", false},
	} {
		t.Run(tc.method+" "+tc.target, func(t *testing.T) {
			req := httptest.NewRequest(tc.method, tc.target, nil)
			c := e.NewContext(req, httptest.NewRecorder())
			e.Router().Find(tc.method, echo.GetPath(req), c)
			if c.Path() != tc.route {
				t.Fatalf("라우트 패턴: 기대 %q, 실제 %q", tc.route, c.Path())
			}
			if got := isStaticResourceRequest(c); got != tc.static {
				t.Errorf("정적 요청 분류: 기대 %t, 실제 %t", tc.static, got)
			}
		})
	}
}

func TestSplitRateLimiter(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		e := newRateLimitTestServer(t)
		e.GET("/app", func(c echo.Context) error { return c.NoContent(http.StatusNoContent) })

		request := func(method, path string, want int) {
			t.Helper()
			req := httptest.NewRequest(method, path, nil)
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)
			if rec.Code != want {
				t.Fatalf("%s %s 응답 상태: 기대 %d, 실제 %d", method, path, want, rec.Code)
			}
		}

		for range 19 {
			request(http.MethodGet, "/app", http.StatusNoContent)
		}
		for range 24 {
			request(http.MethodGet, "/static/deario.js?v=1", http.StatusOK)
		}
		request(http.MethodGet, "/app", http.StatusNoContent)
		request(http.MethodGet, "/app", http.StatusTooManyRequests)
		request(http.MethodGet, "/manifest.json", http.StatusOK)
		request(http.MethodGet, "/firebase-messaging-sw.js", http.StatusOK)
		// Echo의 기존 HEAD 응답은 405지만 앱 한도가 아니라 정적 한도를 소모한다.
		request(http.MethodHead, "/favicon.ico", http.StatusMethodNotAllowed)
		for i := 27; i < 100; i++ {
			request(http.MethodGet, "/favicon.ico", http.StatusOK)
		}
		request(http.MethodGet, "/favicon.ico", http.StatusTooManyRequests)

		time.Sleep(10 * time.Millisecond)
		request(http.MethodGet, "/favicon.ico", http.StatusOK)
		request(http.MethodGet, "/app", http.StatusTooManyRequests)
		time.Sleep(40 * time.Millisecond)
		request(http.MethodGet, "/app", http.StatusNoContent)
	})
}

func newRateLimitTestServer(t *testing.T) *echo.Echo {
	t.Helper()
	t.Setenv("ENV", "prod")
	t.Setenv("SERVICE_NAME", "deario")
	e := echo.New()
	// 서비스에서 공통 미들웨어보다 먼저 등록하는 PWA 라우트를 재현한다.
	for route, file := range map[string]string{
		"/manifest.json":            "projects/deario/static/manifest.json",
		"/firebase-messaging-sw.js": "shared/static/firebase-messaging-sw.js",
	} {
		filesystem, err := fs.Sub(resources.EmbeddedFiles, file)
		if err != nil {
			t.Fatalf("PWA 정적 파일 시스템 준비 실패: %v", err)
		}
		e.StaticFS(route, filesystem)
	}
	if err := RegisterCommonMiddleware(e); err != nil {
		t.Fatalf("공통 미들웨어 등록 실패: %v", err)
	}
	return e
}

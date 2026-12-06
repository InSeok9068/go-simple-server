package diary_test

import (
	"io/fs"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	resources "simple-server"
	"simple-server/internal/migration"
	"simple-server/projects/deario/db"
	"simple-server/projects/deario/internal/applock"
	"simple-server/projects/deario/internal/diary"

	"github.com/gorilla/sessions"
	"github.com/labstack/echo-contrib/session"
	"github.com/labstack/echo/v4"
)

func TestDiaryNavigation(t *testing.T) {
	t.Setenv("APP_DATABASE_URL", filepath.Join(t.TempDir(), "deario.db"))
	conn, err := db.GetDB()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := db.Close(); err != nil {
			t.Error(err)
		}
	})
	migrations, err := fs.Sub(resources.EmbeddedFiles, "projects/deario/migrations")
	if err != nil {
		t.Fatal(err)
	}
	if err := migration.Up(conn, migrations); err != nil {
		t.Fatal(err)
	}
	queries := db.New(conn)
	const uid, date, content = "navigation-test", "20261201", "테스트 일기 본문"
	if err := queries.CreateUser(t.Context(), db.CreateUserParams{Uid: uid, Name: "테스트", Email: "test@example.com"}); err != nil {
		t.Fatal(err)
	}
	if _, err := queries.UpsertDiaryContent(t.Context(), db.UpsertDiaryContentParams{Uid: uid, Date: date, Content: content}); err != nil {
		t.Fatal(err)
	}

	e := echo.New()
	store := sessions.NewCookieStore([]byte("test-only-navigation-cookie-key"))
	e.Use(session.Middleware(store))
	e.GET("/", applock.GuardIndex(diary.IndexPage))
	seedReq := httptest.NewRequest(http.MethodGet, "/", nil)
	seedRes := httptest.NewRecorder()
	sess, err := store.New(seedReq, "session_v2")
	if err != nil {
		t.Fatal(err)
	}
	sess.Values["uid"] = uid
	if err := sess.Save(seedReq, seedRes); err != nil {
		t.Fatal(err)
	}
	cookie := seedRes.Result().Cookies()[0]

	get := func(authed, partial bool) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/?date="+date, nil)
		if authed {
			req.AddCookie(cookie)
		}
		if partial {
			req.Header.Set("HX-Request", "true")
			req.Header.Set("HX-Target", "diary-main")
		}
		res := httptest.NewRecorder()
		e.ServeHTTP(res, req)
		return res
	}

	t.Run("첫 문서의 로그인 표시는 서버 세션을 따른다", func(t *testing.T) {
		for _, authed := range []bool{true, false} {
			res := get(authed, false)
			body := res.Body.String()
			if res.Code != http.StatusOK || res.Header().Get("Cache-Control") != "no-store" ||
				strings.Contains(body, `id="logout"`) != authed || strings.Contains(body, `id="login"`) == authed ||
				strings.Contains(body, content) != authed {
				t.Fatalf("세션=%t, 첫 문서 응답 상태=%d, 헤더 또는 본문이 예상과 다릅니다.", authed, res.Code)
			}
		}
	})
	t.Run("날짜 변경은 일기 영역만 반환한다", func(t *testing.T) {
		res := get(true, true)
		body := res.Body.String()
		if res.Code != http.StatusOK || res.Header().Get("HX-Push-Url") != "/?date="+date ||
			!strings.HasPrefix(body, `<main id="diary-main"`) || !strings.Contains(body, content) || strings.Contains(body, `<head>`) {
			t.Fatalf("일기 부분 응답 상태=%d, 헤더 또는 본문이 예상과 다릅니다.", res.Code)
		}
	})
	t.Run("세션이 없거나 잠긴 상태에는 본문을 반환하지 않는다", func(t *testing.T) {
		if res := get(false, true); res.Code != http.StatusUnauthorized || strings.Contains(res.Body.String(), content) {
			t.Fatalf("미인증 부분 응답 상태=%d", res.Code)
		}
		if err := queries.UpdateAppLock(t.Context(), db.UpdateAppLockParams{Uid: uid, AppLockEnabled: 1, AppLockPinHash: "잠금 테스트"}); err != nil {
			t.Fatal(err)
		}
		if res := get(true, true); res.Code != http.StatusNoContent || res.Header().Get("HX-Redirect") != "/app-lock" || res.Body.Len() != 0 {
			t.Fatalf("잠긴 부분 응답 상태=%d, 본문 길이=%d", res.Code, res.Body.Len())
		}
	})
}

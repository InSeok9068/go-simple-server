package diary

import (
	"database/sql"
	"errors"
	"net/http"
	"os"
	"strings"
	"time"

	"simple-server/internal/validate"
	"simple-server/pkg/util/authutil"
	"simple-server/projects/deario/db"
	"simple-server/projects/deario/internal/deariodate"
	"simple-server/projects/deario/views/components"
	"simple-server/projects/deario/views/pages"

	"github.com/labstack/echo/v4"
)

// IndexPage는 메인 페이지를 렌더링한다.
func IndexPage(c echo.Context) error {
	date, err := deariodate.NormalizeWithDefault(c.QueryParam("date"))
	if err != nil {
		return err
	}

	c.Response().Header().Set(echo.HeaderCacheControl, "no-store")
	partial := c.Request().Header.Get("HX-Request") == "true" && c.Request().Header.Get("HX-Target") == "diary-main"
	uid, authErr := authutil.SessionUID(c)
	if authErr != nil {
		if partial {
			return authErr
		}
		return pages.Index(os.Getenv("APP_TITLE"), date, "", "0", false, false, false).Render(c.Request().Context(), c.Response().Writer)
	}

	queries, err := db.GetQueries()
	if err != nil {
		return err
	}

	diary, errDiary := queries.GetDiary(c.Request().Context(), db.GetDiaryParams{
		Uid:  uid,
		Date: date,
	})

	if errDiary != nil && !errors.Is(errDiary, sql.ErrNoRows) {
		return errDiary
	}

	mood := diaryMood(diary, errDiary)
	hasAIData := errDiary == nil && hasDiaryAIData(diary)
	hasImageData := errDiary == nil && hasDiaryImageData(diary)

	if partial {
		c.Response().Header().Set("HX-Push-Url", "/?date="+date)
		return pages.DiaryDay(date, diary.Content, mood, hasAIData, hasImageData).Render(c.Request().Context(), c.Response().Writer)
	}
	return pages.Index(os.Getenv("APP_TITLE"), date, diary.Content, mood, hasAIData, hasImageData, true).Render(c.Request().Context(), c.Response().Writer)
}

// GetDiary는 특정 날짜의 일기를 조회한다.
func GetDiary(c echo.Context) error {
	uid, err := authutil.SessionUID(c)
	if err != nil {
		return err
	}

	date, err := deariodate.NormalizeWithDefault(c.FormValue("date"))
	if err != nil {
		return err
	}

	queries, err := db.GetQueries()
	if err != nil {
		return err
	}

	diary, err := queries.GetDiary(c.Request().Context(), db.GetDiaryParams{
		Uid:  uid,
		Date: date,
	})

	if err != nil {
		return components.DiaryContentForm(date, "").Render(c.Request().Context(), c.Response().Writer)
	}
	return components.DiaryContentForm(diary.Date, diary.Content).Render(c.Request().Context(), c.Response().Writer)
}

// ListDiaries는 일기 날짜 목록을 반환한다.
func ListDiaries(c echo.Context) error {
	uid, err := authutil.SessionUID(c)
	if err != nil {
		return err
	}

	page := c.QueryParam("page")
	if page == "" {
		page = "1"
	}

	queries, err := db.GetQueries()
	if err != nil {
		return err
	}

	diarys, err := queries.ListDiarys(c.Request().Context(), db.ListDiarysParams{
		Uid:     uid,
		Column2: page,
	})
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "목록을 가져오지 못했습니다.")
	}

	items := make([]components.DiaryListItem, 0, len(diarys))
	for _, diary := range diarys {
		items = append(items, components.DiaryListItem{Date: diary.Date})
	}

	return components.DiaryListItems(items).Render(c.Request().Context(), c.Response().Writer)
}

// MonthlyDiaryDates는 특정 월에 작성한 일기 날짜 목록을 반환한다.
func MonthlyDiaryDates(c echo.Context) error {
	uid, err := authutil.SessionUID(c)
	if err != nil {
		return err
	}

	month := c.QueryParam("month")
	if month == "" {
		month = time.Now().Format("200601")
	}

	queries, err := db.GetQueries()
	if err != nil {
		return err
	}

	dates, err := queries.ListDiaryDatesByMonth(c.Request().Context(), db.ListDiaryDatesByMonthParams{
		Uid:  uid,
		Date: month,
	})
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "목록을 가져오지 못했습니다.")
	}

	return c.JSON(http.StatusOK, dates)
}

// RedirectToRandomDiary는 무작위 일기 날짜로 이동한다.
func RedirectToRandomDiary(c echo.Context) error {
	uid, err := authutil.SessionUID(c)
	if err != nil {
		return err
	}

	queries, err := db.GetQueries()
	if err != nil {
		return err
	}

	userSetting, err := queries.GetUserSetting(c.Request().Context(), uid)
	if err != nil {
		return err
	}

	dateLimit := time.Now().AddDate(0, 0, -int(userSetting.RandomRange)).Format("20060102")

	diary, err := queries.GetDiaryRandom(c.Request().Context(), db.GetDiaryRandomParams{
		Uid:  uid,
		Date: dateLimit,
	})

	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "작성한 일기장이 없습니다.")
	}

	c.Response().Header().Set(echo.HeaderCacheControl, "no-store")
	location := "/?date=" + diary.Date
	if c.Request().Header.Get("HX-Request") != "true" {
		return c.Redirect(http.StatusSeeOther, location)
	}

	c.Response().Header().Set("HX-Push-Url", location)
	return pages.DiaryDay(diary.Date, diary.Content, diaryMood(diary, nil), hasDiaryAIData(diary), hasDiaryImageData(diary)).Render(c.Request().Context(), c.Response().Writer)
}

// SaveDiary는 일기를 저장하거나 수정한다.
func SaveDiary(c echo.Context) error {
	uid, err := authutil.SessionUID(c)
	if err != nil {
		return err
	}

	type saveDiaryDTO struct {
		Date    string `form:"date" validate:"required" message:"날짜가 필요합니다."`
		Content string `form:"content"`
	}
	var dto saveDiaryDTO
	if err := c.Bind(&dto); err != nil {
		return echo.NewHTTPError(http.StatusBadRequest, "요청 본문이 올바르지 않습니다.")
	}
	if err := c.Validate(&dto); err != nil {
		return validate.HTTPError(err, &dto)
	}

	date, err := deariodate.NormalizeRequired(dto.Date)
	if err != nil {
		return err
	}
	content := strings.TrimSpace(dto.Content)

	queries, err := db.GetQueries()
	if err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "시스템 오류가 발생했습니다.")
	}

	if content == "" {
		diary, err := queries.GetDiary(c.Request().Context(), db.GetDiaryParams{
			Uid:  uid,
			Date: date,
		})
		if errors.Is(err, sql.ErrNoRows) {
			return c.NoContent(http.StatusNoContent)
		}
		if err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, "일기 조회에 실패했습니다.")
		}
		if hasDiaryLinkedData(diary) {
			if _, err := queries.UpdateDiary(c.Request().Context(), db.UpdateDiaryParams{
				Content: "",
				ID:      diary.ID,
			}); err != nil {
				return echo.NewHTTPError(http.StatusInternalServerError, "수정 실패")
			}

			return c.NoContent(http.StatusNoContent)
		}
		if err := queries.DeleteDiary(c.Request().Context(), diary.ID); err != nil {
			return echo.NewHTTPError(http.StatusInternalServerError, "수정 실패")
		}

		return c.NoContent(http.StatusNoContent)
	}

	if _, err := queries.UpsertDiaryContent(c.Request().Context(), db.UpsertDiaryContentParams{
		Uid:     uid,
		Content: content,
		Date:    date,
	}); err != nil {
		return echo.NewHTTPError(http.StatusInternalServerError, "일기 저장에 실패했습니다. 다시 시도해주세요.")
	}

	return c.NoContent(http.StatusNoContent)
}

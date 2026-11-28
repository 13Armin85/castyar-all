package httpapi

import (
	"castyar/backend/internal/catalog"
	"castyar/backend/internal/membership"
	"errors"
	"net/mail"
	"net/url"
	"strings"
	"unicode/utf8"
)

type Birth struct {
	Y int `json:"y"`
	M int `json:"m"`
	D int `json:"d"`
}

type Account struct {
	First     string `json:"first"`
	Last      string `json:"last"`
	Gender    string `json:"gender"`
	Birth     *Birth `json:"birth"`
	Province  string `json:"province"`
	City      string `json:"city"`
	Email     string `json:"email"`
	Instagram string `json:"instagram"`
	IMDB      string `json:"imdb"`
}

type Media struct {
	ProjectTitle string `json:"projectTitle,omitempty"`
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	URL          string `json:"url"`
	Done         bool   `json:"done"`
}

type Appearance struct {
	Height string `json:"height"`
	Weight string `json:"weight"`
	Hair   string `json:"hair"`
	Eyes   string `json:"eyes"`
}

type SavedFields struct {
	SpecialAppearance bool `json:"specialAppearance"`
	Biography         bool `json:"biography"`
	OtherLang         bool `json:"otherLang"`
}

type Profile struct {
	Avatar                  string      `json:"avatar"`
	Langs                   []string    `json:"langs"`
	OtherLang               string      `json:"otherLang"`
	Appearance              Appearance  `json:"appearance"`
	PersonalSkills          []string    `json:"personalSkills"`
	SpecialAppearanceStatus string      `json:"specialAppearanceStatus"`
	SpecialAppearance       string      `json:"specialAppearance"`
	Biography               string      `json:"biography"`
	ProfileSaved            SavedFields `json:"profileSaved"`
	Awards                  []Media     `json:"awards"`
	Gallery                 []Media     `json:"gallery"`
	NID                     string      `json:"nid"`
	// Catalog holds the answers to the catalog API; nil leaves them unchanged.
	Catalog *catalog.Profile `json:"catalog,omitempty"`
}

type Specialty struct {
	Version      int64              `json:"version"`
	Taxonomy     *SpecialtyTaxonomy `json:"taxonomy,omitempty"`
	ReviewStatus string             `json:"reviewStatus,omitempty"`
	ID           int64              `json:"id"`
	Group        string             `json:"group"`
	Roles        []string           `json:"roles"`
	Step         int                `json:"step"`
	Saved        bool               `json:"saved"`
	Actor        Profile            `json:"actor"`
	Abilities    []string           `json:"abilities"`
	Experience   string             `json:"experience"`
	Experiences  []string           `json:"experiences"`
	Resume       string             `json:"resume"`
	ResumeSaved  bool               `json:"resumeSaved"`
	Travel       string             `json:"travel"`
	Images       []Media            `json:"images"`
	Videos       []Media            `json:"videos"`
	Status       string             `json:"status"`
	// Filters are schema choices of the group, keyed by section position.
	Filters map[string][]string `json:"filters"`
	// Catalog stores the profile-type/subtype answers for this specialty only.
	Catalog *catalog.Profile `json:"catalog,omitempty"`
}

func validateAccount(a Account) error {
	if strings.TrimSpace(a.First) == "" || strings.TrimSpace(a.Last) == "" || len(a.First) > 200 || len(a.Last) > 200 {
		return errors.New("نام و نام خانوادگی معتبر وارد کنید")
	}
	if a.Gender != "" && a.Gender != "male" && a.Gender != "female" {
		return errors.New("جنسیت نامعتبر است")
	}
	if a.Email != "" {
		address, err := mail.ParseAddress(a.Email)
		if err != nil || address.Address != a.Email {
			return errors.New("ایمیل معتبر وارد کنید")
		}
	}
	if a.Birth != nil && (a.Birth.Y < 1200 || a.Birth.Y > 1500 || a.Birth.M < 1 || a.Birth.M > 12 || a.Birth.D < 1 || a.Birth.D > 31 || a.Birth.M > 6 && a.Birth.D > 30) {
		return errors.New("تاریخ تولد نامعتبر است")
	}
	if len(a.Instagram) > 30 || strings.ContainsAny(a.Instagram, " /@<>\"'") {
		return errors.New("آیدی اینستاگرام نامعتبر است")
	}
	if a.IMDB != "" {
		raw := a.IMDB
		if !strings.Contains(raw, "://") {
			raw = "https://" + raw
		}
		u, err := url.Parse(raw)
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || (u.Hostname() != "imdb.com" && u.Hostname() != "www.imdb.com") {
			return errors.New("لینک IMDb نامعتبر است")
		}
	}
	if len(a.Province) > 200 || len(a.City) > 200 || len(a.IMDB) > 500 {
		return errors.New("اطلاعات حساب بیش از حد طولانی است")
	}
	return nil
}

func validateProfile(p Profile, plan string) error {
	limits := membership.For(plan)
	if len(p.Gallery) > limits.PublicGallery || len(p.Awards) > limits.Awards || len(p.Langs) > 20 || len(p.PersonalSkills) > 30 {
		return errors.New("تعداد موارد از سقف پلن بیشتر است")
	}
	for _, s := range []string{p.OtherLang, p.SpecialAppearance, p.Biography} {
		if utf8.RuneCountInString(s) > 5000 {
			return errors.New("متن باید کمتر از ۵۰۰۰ حرف باشد")
		}
	}
	for _, s := range append(append([]string{}, p.Langs...), p.PersonalSkills...) {
		if len(s) > 200 {
			return errors.New("عنوان نامعتبر است")
		}
	}
	for _, s := range []string{p.Appearance.Height, p.Appearance.Weight, p.Appearance.Hair, p.Appearance.Eyes} {
		if len(s) > 100 {
			return errors.New("ویژگی ظاهری نامعتبر است")
		}
	}
	if p.SpecialAppearanceStatus != "" && p.SpecialAppearanceStatus != "yes" && p.SpecialAppearanceStatus != "no" {
		return errors.New("وضعیت مشخصات ظاهری نامعتبر است")
	}
	if p.NID != "" {
		if len(p.NID) != 10 || strings.Trim(p.NID, "0123456789") != "" {
			return errors.New("کد ملی باید ۱۰ رقم باشد")
		}
	}
	return nil
}

func validateSpecialty(s Specialty, submit bool, plan string) error {
	limits := membership.For(plan)
	if membership.Exceeded(limits.SpecialtyRoles, len(s.Roles)) {
		return errors.New("در پلن رایگان فقط یک عنوان شغلی قابل انتخاب است")
	}
	if len(s.Images) > limits.SpecialtyImages || membership.Exceeded(limits.SpecialtyVideos, len(s.Videos)) {
		return errors.New("تعداد تصاویر یا ویدئوها از سقف پلن بیشتر است")
	}
	for _, items := range [][]Media{s.Images, s.Videos} {
		for _, m := range items {
			if utf8.RuneCountInString(m.ProjectTitle) > 80 || strings.ContainsAny(m.ProjectTitle, "\x00\r\n") {
				return errors.New("نام پروژه باید حداکثر ۸۰ حرف و یک خط باشد")
			}
		}
	}

	if catalog.FindGroup(s.Group) == nil {
		return errors.New("گروه شغلی نامعتبر است")
	}
	if err := catalog.ValidateFilters(s.Group, s.Filters); err != nil {
		return err
	}
	if s.Step < 1 || s.Step > 4 || len(s.Roles) > 20 || len(s.Abilities) > 20 || len(s.Experiences) > 20 || len(s.Resume) > 20000 {
		return errors.New("اطلاعات تخصص نامعتبر است")
	}
	if err := validateProfile(s.Actor, plan); err != nil {
		return err
	}
	if s.Catalog != nil {
		t := catalog.FindType(s.Catalog.TypeID)
		if t == nil || t.Slug != catalog.FindGroup(s.Group).ProfileTypeSlug {
			return errors.New("نوع اطلاعات تخصص با گروه انتخاب‌شده مطابقت ندارد")
		}
		if len(s.Roles) == 0 {
			return errors.New("حداقل یک عنوان شغلی را انتخاب کنید")
		}
		if submit {
			return catalog.Validate(*s.Catalog)
		}
		return catalog.ValidateProfile(*s.Catalog)
	}
	if !submit {
		return nil
	}
	if len(s.Roles) == 0 || len(s.Images) == 0 {
		return errors.New("اطلاعات تخصص و حداقل یک تصویر لازم است")
	}
	// Appearance details are collected only for the acting group.
	if s.Group == "acting" {
		a := s.Actor
		if len(s.Abilities) == 0 || a.Appearance.Height == "" || a.Appearance.Weight == "" || a.Appearance.Hair == "" || a.Appearance.Eyes == "" || len(a.Langs) == 0 {
			return errors.New("اطلاعات تخصص و حداقل یک تصویر لازم است")
		}
		if (a.SpecialAppearanceStatus != "yes" && a.SpecialAppearanceStatus != "no") || a.SpecialAppearanceStatus == "yes" && strings.TrimSpace(a.SpecialAppearance) == "" {
			return errors.New("مشخصات ظاهری را تکمیل کنید")
		}
		for _, l := range a.Langs {
			if l == "سایر" && strings.TrimSpace(a.OtherLang) == "" {
				return errors.New("زبان دیگر را وارد کنید")
			}
		}
	}
	if s.Travel != "yes" && s.Travel != "no" {
		return errors.New("وضعیت امکان سفر را مشخص کنید")
	}
	if s.Experience != "experienced" && s.Experience != "interested" {
		return errors.New("وضعیت سابقه نامعتبر است")
	}
	if s.Experience == "experienced" && (len(s.Experiences) == 0 || strings.TrimSpace(s.Resume) == "") {
		return errors.New("شرح سابقه الزامی است")
	}
	return nil
}

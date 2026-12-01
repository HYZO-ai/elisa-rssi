package main

// Veille sécurité : collecte horaire des alertes publiques (CERT-FR, CERT Santé, CCB, CERT-EU, CISA KEV),
// enrichissement CVSS (NVD), dédoublonnage par CVE / référence et classement.
// Sécurité : requêtes sortantes en https vers une liste fermée de domaines, redirections contrôlées,
// tailles bornées ; aucune donnée client n'est envoyée (le rapprochement avec l'inventaire se fait
// dans l'interface, sur ce poste). Le cache ne contient que des informations publiques.

import (
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"html"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"
)

type veilleSource struct {
	ID, Name, Kind, URL, Home string
}

var veilleSources = []veilleSource{
	{"certfr-ale", "CERT-FR · Alertes", "certfr", "https://cert.cyber.gouv.fr/alerte/feed/", "https://cert.cyber.gouv.fr/alerte/"},
	{"certfr-avi", "CERT-FR · Avis", "certfr", "https://cert.cyber.gouv.fr/avis/feed/", "https://cert.cyber.gouv.fr/avis/"},
	{"certsante", "CERT Santé (ANS)", "rss", "https://cyberveille.esante.gouv.fr/alertes-et-vulnerabilites/rss.xml", "https://cyberveille.esante.gouv.fr/alertes-et-vulnerabilites"},
	{"ccb", "CCB Belgique (CERT.be)", "rss", "https://ccb.belgium.be/advisories.xml", "https://ccb.belgium.be/fr/advisories"},
	{"certeu", "CERT-EU", "certeu", "https://cert.europa.eu/publications/security-advisories-rss", "https://cert.europa.eu/publications/security-advisories/"},
	{"kev", "CISA KEV (failles exploitées)", "kev", "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json", "https://www.cisa.gov/known-exploited-vulnerabilities-catalog"},
}

const nvdAPI = "https://services.nvd.nist.gov/rest/json/cves/2.0?cveId="

// Domaines joignables (https uniquement) : toute autre destination, y compris après redirection, est refusée.
var veilleHosts = map[string]bool{
	"cert.cyber.gouv.fr": true, "www.cert.cyber.gouv.fr": true, "www.cert.ssi.gouv.fr": true, "cert.ssi.gouv.fr": true,
	"cyberveille.esante.gouv.fr": true, "ccb.belgium.be": true, "cert.europa.eu": true, "www.cert.europa.eu": true,
	"www.cisa.gov": true, "services.nvd.nist.gov": true,
}

var (
	reCVE      = regexp.MustCompile(`CVE-\d{4}-\d{4,7}`)
	reCertFR   = regexp.MustCompile(`CERTFR-\d{4}-(?:ALE|AVI)-\d{3,5}`)
	reTags     = regexp.MustCompile(`<[^>]*>`)
	reSpaces   = regexp.MustCompile(`\s+`)
	reCertEUNo = regexp.MustCompile(`^\s*(\d{4}-\d{3})\s*:\s*`)
	reFRDate   = regexp.MustCompile(`\s*\(\d{1,2} [^)]*\d{4}\)\s*$`)
	reWarnPre  = regexp.MustCompile(`(?i)^\s*(warning|avis|advisory)\s*[:\-–]\s*`)
	rePatchSuf = regexp.MustCompile(`(?i)[\s,.;:!–-]*(patch|update) (immediately|now|asap)[!. ]*$`)
	reMaj      = regexp.MustCompile(`(?i)^\[m[àa]j\]\s*`)
	reRCE      = regexp.MustCompile(`\brce\b`)
	reExploit  = regexp.MustCompile(`(?i)activement exploitée|exploitée activement|exploitation active|fait l'objet d'une exploitation|exploitée dans le cadre d'attaques|actively exploited|active(?:ly)? (?:unauthenticated )?(?:\w+ )?exploitation|is being exploited|under active exploitation`)
	reNegate   = regexp.MustCompile(`(?i)\b(no|not|pas|aucune?|sans|without)\b[^.]{0,25}$`)
)

const (
	veilleEvery   = time.Hour
	veilleMinGap  = 90 * time.Second // actualisation manuelle : pas plus d'une fois toutes les 90 s
	veilleWindow  = 120 * 24 * time.Hour
	veilleAlerts  = 400 * 24 * time.Hour // alertes CERT-FR encore ouvertes
	veilleKEVDays = 30
	nvdGap        = 6500 * time.Millisecond // API publique NVD : 5 requêtes / 30 s
	nvdMaxPerItem = 25
)

// ---------- modèle ----------

type vProd struct {
	Vendor  string `json:"v"`
	Product string `json:"p"`
	SCADA   bool   `json:"s,omitempty"`
}

type vRaw struct {
	Src      string    `json:"src"`
	Ref      string    `json:"ref"`
	Title    string    `json:"title"`
	URL      string    `json:"url"`
	Date     time.Time `json:"date"`
	Upd      time.Time `json:"upd"`
	Sum      string    `json:"sum,omitempty"`
	CVEs     []string  `json:"cves,omitempty"`
	Prods    []vProd   `json:"prods,omitempty"`
	Affected []string  `json:"aff,omitempty"`
	Risks    []string  `json:"risks,omitempty"`
	Links    []string  `json:"links,omitempty"`
	Closed   bool      `json:"closed,omitempty"`
	Detail   time.Time `json:"detail,omitempty"` // date de récupération du détail (JSON)
	Seen     time.Time `json:"seen"`
}

type vCVE struct {
	Score  float64   `json:"s"`
	Vector string    `json:"v,omitempty"`
	Sev    string    `json:"sev,omitempty"`
	At     time.Time `json:"at"`
	Tries  int       `json:"n,omitempty"`
}

type vKEV struct {
	Added  string `json:"a"`
	Ransom bool   `json:"r,omitempty"`
	Vendor string `json:"v,omitempty"`
	Prod   string `json:"p,omitempty"`
	Name   string `json:"n,omitempty"`
	Desc   string `json:"d,omitempty"`
	Due    string `json:"due,omitempty"`
}

type vSrcState struct {
	OK    bool      `json:"ok"`
	Err   string    `json:"err,omitempty"`
	Count int       `json:"count"`
	At    time.Time `json:"at"`
}

type vCache struct {
	V       int                   `json:"v"`
	Enabled *bool                 `json:"enabled,omitempty"`
	LastRun time.Time             `json:"lastRun"`
	Raw     map[string]*vRaw      `json:"raw"`
	CVE     map[string]*vCVE      `json:"cve"`
	KEV     map[string]vKEV       `json:"kev"`
	Src     map[string]*vSrcState `json:"src"`
}

type veille struct {
	mu      sync.Mutex
	dir     string
	c       vCache
	running bool
	trigger chan struct{}
	queue   []string // CVE à enrichir (NVD), par priorité
	queued  map[string]bool
	view    []vItem
	viewAt  time.Time
	dirty   bool
	client  *http.Client
	now     func() time.Time
	gap     time.Duration // pause entre deux requêtes de détail
	nvdGap  time.Duration
}

func newVeille(dir string) *veille {
	v := &veille{dir: dir, trigger: make(chan struct{}, 1), queued: map[string]bool{}, now: time.Now, gap: 250 * time.Millisecond, nvdGap: nvdGap}
	v.client = veilleClient()
	v.load()
	return v
}

func veilleClient() *http.Client {
	tr := http.DefaultTransport.(*http.Transport).Clone()
	tr.Proxy = veilleProxy()
	tr.TLSClientConfig = &tls.Config{MinVersion: tls.VersionTLS12}
	tr.MaxResponseHeaderBytes = 64 << 10
	return &http.Client{
		Timeout:   40 * time.Second,
		Transport: tr,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) >= 4 {
				return errors.New("trop de redirections")
			}
			if !veilleURLAllowed(req.URL) {
				return fmt.Errorf("redirection refusée vers %s", req.URL.Host)
			}
			return nil
		},
	}
}

func veilleURLAllowed(u *url.URL) bool {
	return u != nil && u.Scheme == "https" && u.User == nil && veilleHosts[strings.ToLower(u.Hostname())] && (u.Port() == "" || u.Port() == "443")
}

func (v *veille) path() string { return filepath.Join(v.dir, "veille_cache.json") }

func (v *veille) load() {
	v.c = vCache{V: 1}
	if raw, err := os.ReadFile(v.path()); err == nil && len(raw) < 64<<20 {
		if json.Unmarshal(raw, &v.c) != nil {
			v.c = vCache{V: 1}
		}
	}
	if v.c.Raw == nil {
		v.c.Raw = map[string]*vRaw{}
	}
	if v.c.CVE == nil {
		v.c.CVE = map[string]*vCVE{}
	}
	if v.c.KEV == nil {
		v.c.KEV = map[string]vKEV{}
	}
	if v.c.Src == nil {
		v.c.Src = map[string]*vSrcState{}
	}
	v.dirty = true
}

// save : appelant sous verrou
func (v *veille) save() {
	raw, err := json.Marshal(&v.c)
	if err == nil {
		err = atomicWrite(v.path(), raw)
	}
	if err != nil {
		logf("veille : enregistrement du cache : %v", err)
	}
}

func (v *veille) enabled() bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	return v.c.Enabled == nil || *v.c.Enabled
}

func (v *veille) setEnabled(on bool) {
	v.mu.Lock()
	v.c.Enabled = &on
	v.save()
	v.mu.Unlock()
	if on {
		v.kick()
	}
}

func (v *veille) kick() {
	select {
	case v.trigger <- struct{}{}:
	default:
	}
}

// requestRefresh : actualisation manuelle (bornée)
func (v *veille) requestRefresh() error {
	v.mu.Lock()
	last, running := v.c.LastRun, v.running
	v.mu.Unlock()
	if running {
		return nil
	}
	if d := v.now().Sub(last); d < veilleMinGap {
		return fmt.Errorf("actualisation faite il y a %d s : réessaie dans %d s", int(d.Seconds()), int((veilleMinGap - d).Seconds()))
	}
	v.kick()
	return nil
}

// loop : collecte au démarrage puis toutes les heures, tant que la veille est activée.
func (v *veille) loop(ctx context.Context) {
	go v.nvdLoop(ctx)
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	first := time.After(4 * time.Second)
	for {
		select {
		case <-ctx.Done():
			return
		case <-first:
		case <-t.C:
		case <-v.trigger:
			if v.enabled() {
				v.run(ctx)
			}
			continue
		}
		v.mu.Lock()
		due := v.now().Sub(v.c.LastRun) >= veilleEvery
		v.mu.Unlock()
		if due && v.enabled() {
			v.run(ctx)
		}
	}
}

func (v *veille) run(ctx context.Context) {
	v.mu.Lock()
	if v.running {
		v.mu.Unlock()
		return
	}
	v.running = true
	v.mu.Unlock()
	defer func() {
		v.mu.Lock()
		v.running = false
		v.c.LastRun = v.now()
		v.dirty = true
		v.prune()
		v.save()
		v.mu.Unlock()
	}()
	for _, s := range veilleSources {
		if ctx.Err() != nil {
			return
		}
		n, err := v.fetchSource(ctx, s)
		v.mu.Lock()
		st := &vSrcState{OK: err == nil, Count: n, At: v.now()}
		if err != nil {
			st.Err = shortErr(err)
			logf("veille : %s : %v", s.Name, err)
			if old := v.c.Src[s.ID]; old != nil {
				st.Count = old.Count
			}
		}
		v.c.Src[s.ID] = st
		v.dirty = true
		v.mu.Unlock()
	}
	v.mu.Lock()
	v.planNVD()
	v.mu.Unlock()
}

func shortErr(err error) string {
	s := err.Error()
	switch {
	case strings.Contains(s, "no such host") || strings.Contains(s, "dial tcp"):
		return "site injoignable (connexion Internet ou proxy ?)"
	case strings.Contains(s, "timeout") || strings.Contains(s, "deadline"):
		return "délai dépassé"
	case strings.Contains(s, "certificate") || strings.Contains(s, "x509"):
		return "certificat TLS refusé (inspection TLS du proxy ?)"
	}
	if len(s) > 140 {
		s = s[:140] + "…"
	}
	return s
}

// ---------- requêtes ----------

func (v *veille) get(ctx context.Context, raw string, limit int64) ([]byte, error) {
	u, err := url.Parse(raw)
	if err != nil || !veilleURLAllowed(u) {
		return nil, fmt.Errorf("destination non autorisée : %s", raw)
	}
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	req.Header.Set("User-Agent", "ELISA-veille/"+appVersion)
	req.Header.Set("Accept", "application/json, application/rss+xml, application/xml;q=0.9, */*;q=0.5")
	resp, err := v.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		io.Copy(io.Discard, io.LimitReader(resp.Body, 1<<16))
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	b, err := io.ReadAll(io.LimitReader(resp.Body, limit+1))
	if err != nil {
		return nil, err
	}
	if int64(len(b)) > limit {
		return nil, errors.New("réponse trop volumineuse")
	}
	return b, nil
}

type rssItem struct {
	Title string `xml:"title"`
	Link  string `xml:"link"`
	Desc  string `xml:"description"`
	Date  string `xml:"pubDate"`
	GUID  string `xml:"guid"`
}

func parseRSS(b []byte) ([]rssItem, error) {
	var doc struct {
		Items []rssItem `xml:"channel>item"`
	}
	d := xml.NewDecoder(strings.NewReader(string(b)))
	d.Strict = false
	d.Entity = xml.HTMLEntity
	d.CharsetReader = func(cs string, in io.Reader) (io.Reader, error) { return in, nil }
	if err := d.Decode(&doc); err != nil {
		return nil, fmt.Errorf("flux illisible : %v", err)
	}
	for i := range doc.Items {
		doc.Items[i].Title = cleanText(doc.Items[i].Title, 300)
		doc.Items[i].Link = strings.TrimSpace(doc.Items[i].Link)
	}
	return doc.Items, nil
}

func cleanText(s string, max int) string {
	s = html.UnescapeString(reTags.ReplaceAllString(s, " "))
	s = strings.ReplaceAll(s, `\[`, "[")
	s = strings.ReplaceAll(s, `\]`, "]")
	s = strings.TrimSpace(reSpaces.ReplaceAllString(s, " "))
	if r := []rune(s); len(r) > max {
		s = strings.TrimSpace(string(r[:max])) + "…"
	}
	return s
}

func parseWhen(s string) time.Time {
	s = strings.TrimSpace(s)
	for _, l := range []string{time.RFC1123Z, time.RFC1123, "Mon, 2 Jan 2006 15:04:05 -0700", "Mon, 2 Jan 2006 15:04:05 MST", time.RFC3339, "2006-01-02T15:04:05.999999", "2006-01-02T15:04:05", "2006-01-02", "02-01-2006 15:04:05"} {
		if t, err := time.Parse(l, s); err == nil {
			return t.UTC()
		}
	}
	return time.Time{}
}

func uniqCVEs(text ...string) []string {
	seen := map[string]bool{}
	var out []string
	for _, t := range text {
		for _, c := range reCVE.FindAllString(t, -1) {
			if !seen[c] {
				seen[c] = true
				out = append(out, c)
			}
		}
	}
	sortCVEs(out)
	if len(out) > 400 {
		out = out[:400]
	}
	return out
}

// sortCVEs : du plus récent au plus ancien (année puis numéro)
func sortCVEs(l []string) {
	key := func(c string) (int, int) {
		var y, n int
		fmt.Sscanf(c, "CVE-%d-%d", &y, &n)
		return y, n
	}
	sort.Slice(l, func(i, j int) bool {
		yi, ni := key(l[i])
		yj, nj := key(l[j])
		if yi != yj {
			return yi > yj
		}
		return ni > nj
	})
}

func safeLink(s string) string {
	u, err := url.Parse(strings.TrimSpace(s))
	if err != nil || !veilleURLAllowed(u) {
		return ""
	}
	return u.String()
}

func (v *veille) fetchSource(ctx context.Context, s veilleSource) (int, error) {
	switch s.Kind {
	case "kev":
		return v.fetchKEV(ctx, s)
	}
	b, err := v.get(ctx, s.URL, 16<<20)
	if err != nil {
		return 0, err
	}
	items, err := parseRSS(b)
	if err != nil {
		return 0, err
	}
	now := v.now()
	n, details := 0, 0
	for _, it := range items {
		if ctx.Err() != nil {
			break
		}
		date := parseWhen(it.Date)
		link := safeLink(it.Link)
		if link == "" {
			link = safeLink(it.GUID)
		}
		r := &vRaw{Src: s.ID, Title: it.Title, URL: link, Date: date, Upd: date, Seen: now}
		switch s.Kind {
		case "certfr":
			r.Ref = reCertFR.FindString(it.Link + " " + it.GUID)
			if r.Ref == "" {
				continue
			}
			r.Title = strings.TrimSpace(reFRDate.ReplaceAllString(r.Title, ""))
			r.Sum = cleanText(it.Desc, 700)
		case "certeu":
			if m := reCertEUNo.FindStringSubmatch(it.Title); m != nil {
				r.Ref = "CERT-EU-" + m[1]
				r.Title = strings.TrimSpace(it.Title[len(m[0]):])
			} else {
				r.Ref = "CERT-EU-" + shortHash(it.Link+it.Title)
			}
			r.Sum = cleanText(it.Desc, 700)
			r.CVEs = uniqCVEs(it.Title, it.Desc)
		default: // flux RSS génériques (CERT Santé, CCB)
			r.Sum = cleanText(it.Desc, 700)
			r.CVEs = uniqCVEs(it.Title, it.Desc)
			r.Ref = s.ID + "-" + shortHash(firstNonEmpty(it.GUID, it.Link, it.Title))
			r.Title = strings.TrimSpace(reWarnPre.ReplaceAllString(r.Title, ""))
			r.Title = strings.TrimSpace(rePatchSuf.ReplaceAllString(r.Title, ""))
			if s.ID == "certsante" {
				if i := strings.Index(r.Title, " - "); i > 0 && i < 60 {
					r.Prods = []vProd{{Vendor: strings.TrimSpace(r.Title[:i])}}
				}
			}
		}
		if date.IsZero() || now.Sub(date) > veilleAlerts {
			continue
		}
		key := s.ID + "|" + r.Ref
		v.mu.Lock()
		old := v.c.Raw[key]
		needDetail := false
		if s.Kind == "certfr" || s.Kind == "certeu" {
			fresh := old != nil && !old.Detail.IsZero() && old.Title == r.Title
			if old != nil && !old.Closed && s.ID == "certfr-ale" && now.Sub(old.Detail) > 12*time.Hour {
				fresh = false
			}
			win := veilleWindow
			if s.ID == "certfr-ale" {
				win = veilleAlerts
			}
			needDetail = !fresh && now.Sub(date) <= win && details < 60
		}
		if old != nil && !needDetail {
			// on garde le détail déjà récupéré, on rafraîchit l'essentiel
			old.Seen = now
			if old.Title != r.Title && r.Title != "" {
				old.Title = r.Title
			}
			if r.Sum != "" && old.Detail.IsZero() {
				old.Sum = r.Sum
			}
			if len(r.CVEs) > 0 && old.Detail.IsZero() {
				old.CVEs = r.CVEs
			}
			v.mu.Unlock()
			n++
			continue
		}
		v.mu.Unlock()
		if needDetail && link != "" {
			details++
			time.Sleep(v.gap)
			var derr error
			if s.Kind == "certfr" {
				derr = v.certfrDetail(ctx, r, link)
			} else {
				derr = v.certeuDetail(ctx, r, link)
			}
			if derr != nil {
				logf("veille : détail %s : %v", r.Ref, derr)
				if old != nil { // garde l'ancien détail plutôt qu'un élément appauvri
					v.mu.Lock()
					old.Seen = now
					v.mu.Unlock()
					n++
					continue
				}
			}
		}
		v.mu.Lock()
		v.c.Raw[key] = r
		v.dirty = true
		v.mu.Unlock()
		n++
	}
	return n, nil
}

func firstNonEmpty(l ...string) string {
	for _, s := range l {
		if strings.TrimSpace(s) != "" {
			return s
		}
	}
	return ""
}

func shortHash(s string) string {
	h := sha256.Sum256([]byte(s))
	return hex.EncodeToString(h[:6])
}

func jsonURL(link string) string {
	if !strings.HasSuffix(link, "/") {
		link += "/"
	}
	return link + "json/"
}

func (v *veille) certfrDetail(ctx context.Context, r *vRaw, link string) error {
	b, err := v.get(ctx, jsonURL(link), 4<<20)
	if err != nil {
		return err
	}
	var j struct {
		Title    string                         `json:"title"`
		Summary  string                         `json:"summary"`
		Closed   any                            `json:"closed_at"`
		CVEs     []struct{ Name string }        `json:"cves"`
		Risks    []struct{ Description string } `json:"risks"`
		Affected []struct {
			Description string `json:"description"`
			Product     struct {
				Name   string `json:"name"`
				Vendor struct {
					Name  string `json:"name"`
					SCADA bool   `json:"scada"`
				} `json:"vendor"`
			} `json:"product"`
		} `json:"affected_systems"`
		Revisions []struct {
			Date string `json:"revision_date"`
		} `json:"revisions"`
		Links []struct{ URL, Title string } `json:"links"`
	}
	if err := json.Unmarshal(b, &j); err != nil {
		return fmt.Errorf("JSON illisible : %v", err)
	}
	if t := cleanText(j.Title, 300); t != "" {
		r.Title = t
	}
	if s := cleanText(j.Summary, 900); s != "" {
		r.Sum = s
	}
	r.Closed = j.Closed != nil && fmt.Sprint(j.Closed) != ""
	var cv []string
	for _, c := range j.CVEs {
		cv = append(cv, c.Name)
	}
	r.CVEs = uniqCVEs(strings.Join(cv, " "))
	r.Risks = nil
	for _, x := range j.Risks {
		if t := cleanText(x.Description, 120); t != "" && len(r.Risks) < 10 {
			r.Risks = append(r.Risks, t)
		}
	}
	seenP := map[string]bool{}
	r.Affected, r.Prods = nil, nil
	for _, a := range j.Affected {
		if t := cleanText(a.Description, 160); t != "" && len(r.Affected) < 30 {
			r.Affected = append(r.Affected, t)
		}
		p := vProd{Vendor: cleanText(a.Product.Vendor.Name, 80), Product: cleanText(a.Product.Name, 120), SCADA: a.Product.Vendor.SCADA}
		if k := p.Vendor + "|" + p.Product; p.Product != "" && !seenP[k] && len(r.Prods) < 12 {
			seenP[k] = true
			r.Prods = append(r.Prods, p)
		}
	}
	for _, rv := range j.Revisions {
		if t := parseWhen(rv.Date); t.After(r.Upd) {
			r.Upd = t
		}
	}
	r.Links = nil
	for _, l := range j.Links {
		if ref := reCertFR.FindString(l.URL + " " + l.Title); ref != "" && ref != r.Ref {
			r.Links = append(r.Links, ref)
		}
	}
	r.Detail = v.now()
	return nil
}

func (v *veille) certeuDetail(ctx context.Context, r *vRaw, link string) error {
	b, err := v.get(ctx, jsonURL(link), 4<<20)
	if err != nil {
		return err
	}
	var j struct {
		Title   string `json:"title"`
		Desc    string `json:"description"`
		Content string `json:"content_markdown"`
		Date    string `json:"publish_date"`
	}
	if err := json.Unmarshal(b, &j); err != nil {
		return fmt.Errorf("JSON illisible : %v", err)
	}
	if t := cleanText(j.Title, 300); t != "" {
		r.Title = t
	}
	if d := cleanText(j.Desc, 900); d != "" {
		r.Sum = d
	}
	r.CVEs = uniqCVEs(j.Title, j.Desc, j.Content)
	r.Detail = v.now()
	return nil
}

func (v *veille) fetchKEV(ctx context.Context, s veilleSource) (int, error) {
	b, err := v.get(ctx, s.URL, 24<<20)
	if err != nil {
		return 0, err
	}
	var j struct {
		Vulns []struct {
			CVE     string `json:"cveID"`
			Vendor  string `json:"vendorProject"`
			Product string `json:"product"`
			Name    string `json:"vulnerabilityName"`
			Added   string `json:"dateAdded"`
			Desc    string `json:"shortDescription"`
			Due     string `json:"dueDate"`
			Ransom  string `json:"knownRansomwareCampaignUse"`
		} `json:"vulnerabilities"`
	}
	if err := json.Unmarshal(b, &j); err != nil {
		return 0, fmt.Errorf("catalogue KEV illisible : %v", err)
	}
	if len(j.Vulns) == 0 {
		return 0, errors.New("catalogue KEV vide")
	}
	m := make(map[string]vKEV, len(j.Vulns))
	recent := v.now().AddDate(0, 0, -veilleKEVDays-5).Format("2006-01-02")
	for _, x := range j.Vulns {
		if !reCVE.MatchString(x.CVE) {
			continue
		}
		k := vKEV{Added: x.Added, Ransom: strings.EqualFold(x.Ransom, "Known")}
		if x.Added >= recent { // détail conservé seulement pour les ajouts récents (affichés comme alertes)
			k.Vendor, k.Prod, k.Name, k.Desc, k.Due = cleanText(x.Vendor, 80), cleanText(x.Product, 100), cleanText(x.Name, 200), cleanText(x.Desc, 500), x.Due
		}
		m[x.CVE] = k
	}
	v.mu.Lock()
	v.c.KEV = m
	v.dirty = true
	v.mu.Unlock()
	return len(m), nil
}

// ---------- enrichissement CVSS (NVD) ----------

// planNVD : file des CVE sans score, alertes CERT-FR d'abord, puis par date. Appelant sous verrou.
func (v *veille) planNVD() {
	type cand struct {
		id   string
		prio int
		at   time.Time
	}
	var cs []cand
	seen := map[string]bool{}
	now := v.now()
	add := func(id string, prio int, at time.Time) {
		if seen[id] {
			return
		}
		seen[id] = true
		if c := v.c.CVE[id]; c != nil {
			if c.Score > 0 || c.Tries >= 4 || now.Sub(c.At) < time.Duration(6*(c.Tries+1))*time.Hour {
				return
			}
		}
		cs = append(cs, cand{id, prio, at})
	}
	for _, r := range v.c.Raw {
		if now.Sub(r.Upd) > veilleWindow && !(r.Src == "certfr-ale" && !r.Closed) {
			continue
		}
		prio := 3
		switch r.Src {
		case "certfr-ale":
			prio = 0
		case "certeu", "ccb":
			prio = 1
		case "certsante":
			prio = 2
		}
		for i, c := range r.CVEs {
			if i >= nvdMaxPerItem {
				break
			}
			add(c, prio, r.Upd)
		}
	}
	for id, k := range v.c.KEV {
		if t := parseWhen(k.Added); now.Sub(t) <= veilleKEVDays*24*time.Hour {
			add(id, 1, t)
		}
	}
	sort.Slice(cs, func(i, j int) bool {
		if cs[i].prio != cs[j].prio {
			return cs[i].prio < cs[j].prio
		}
		return cs[i].at.After(cs[j].at)
	})
	v.queue = v.queue[:0]
	v.queued = map[string]bool{}
	for _, c := range cs {
		v.queue = append(v.queue, c.id)
		v.queued[c.id] = true
	}
}

func (v *veille) nvdLoop(ctx context.Context) {
	n := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(v.nvdGap):
		}
		if !v.enabled() {
			continue
		}
		v.mu.Lock()
		if len(v.queue) == 0 {
			if n > 0 {
				v.save()
				n = 0
			}
			v.mu.Unlock()
			continue
		}
		id := v.queue[0]
		v.queue = v.queue[1:]
		delete(v.queued, id)
		v.mu.Unlock()
		score, vec, sev, err := v.nvdLookup(ctx, id)
		v.mu.Lock()
		c := v.c.CVE[id]
		if c == nil {
			c = &vCVE{}
			v.c.CVE[id] = c
		}
		c.At = v.now()
		if err != nil || score == 0 {
			c.Tries++
			if err != nil && strings.Contains(err.Error(), "HTTP 403") { // limitation de débit : on ralentit
				v.queue = append([]string{id}, v.queue...)
				v.queued[id] = true
				c.Tries--
				v.mu.Unlock()
				time.Sleep(30 * time.Second)
				continue
			}
		} else {
			c.Score, c.Vector, c.Sev, c.Tries = score, vec, sev, 0
		}
		v.dirty = true
		n++
		if n >= 10 {
			v.save()
			n = 0
		}
		v.mu.Unlock()
	}
}

func (v *veille) nvdLookup(ctx context.Context, id string) (float64, string, string, error) {
	if !reCVE.MatchString(id) {
		return 0, "", "", errors.New("identifiant invalide")
	}
	b, err := v.get(ctx, nvdAPI+url.QueryEscape(id), 2<<20)
	if err != nil {
		return 0, "", "", err
	}
	return parseNVD(b)
}

func parseNVD(b []byte) (float64, string, string, error) {
	type metric struct {
		Type string `json:"type"`
		Data struct {
			Score  float64 `json:"baseScore"`
			Vector string  `json:"vectorString"`
			Sev    string  `json:"baseSeverity"`
		} `json:"cvssData"`
		Sev string `json:"baseSeverity"`
	}
	var j struct {
		Vulns []struct {
			CVE struct {
				Metrics map[string][]metric `json:"metrics"`
			} `json:"cve"`
		} `json:"vulnerabilities"`
	}
	if err := json.Unmarshal(b, &j); err != nil {
		return 0, "", "", err
	}
	if len(j.Vulns) == 0 {
		return 0, "", "", nil
	}
	// CVSS 3.1 puis 4.0 puis 3.0 puis 2 ; « Primary » (NVD) prioritaire, sinon le score le plus élevé
	for _, k := range []string{"cvssMetricV31", "cvssMetricV40", "cvssMetricV30", "cvssMetricV2"} {
		ms := j.Vulns[0].CVE.Metrics[k]
		if len(ms) == 0 {
			continue
		}
		best := ms[0]
		for _, m := range ms[1:] {
			if (m.Type == "Primary" && best.Type != "Primary") || (m.Type == best.Type && m.Data.Score > best.Data.Score) {
				best = m
			}
		}
		sev := firstNonEmpty(best.Data.Sev, best.Sev)
		return best.Data.Score, best.Data.Vector, sev, nil
	}
	return 0, "", "", nil
}

// ---------- fusion, classement et notation ----------

type vSrcRef struct {
	Src  string `json:"src"`
	Name string `json:"name"`
	Ref  string `json:"ref"`
	URL  string `json:"url,omitempty"`
	Date string `json:"date"`
}

type vCVEView struct {
	ID     string  `json:"id"`
	Score  float64 `json:"score,omitempty"`
	Sev    string  `json:"sev,omitempty"`
	Vector string  `json:"vector,omitempty"`
	KEV    bool    `json:"kev,omitempty"`
}

type vItem struct {
	ID        string     `json:"id"`
	Title     string     `json:"title"`
	Level     string     `json:"level"` // alerte | avis | vuln
	Date      string     `json:"date"`
	Upd       string     `json:"upd"`
	Updated   bool       `json:"updated,omitempty"`
	Closed    bool       `json:"closed,omitempty"`
	Sources   []vSrcRef  `json:"sources"`
	CVEs      []vCVEView `json:"cves"`
	NCVE      int        `json:"ncve"`
	Prods     []string   `json:"prods,omitempty"`
	Affected  []string   `json:"affected,omitempty"`
	Risks     []string   `json:"risks,omitempty"`
	Summary   string     `json:"summary,omitempty"`
	KEV       bool       `json:"kev,omitempty"`
	Exploited bool       `json:"exploited,omitempty"`
	Ransom    bool       `json:"ransom,omitempty"`
	CVSS      float64    `json:"cvss,omitempty"`
	CVSSKnown int        `json:"cvssKnown"`
	Score     float64    `json:"score"`
	Sev       string     `json:"sev"`
	Basis     string     `json:"basis"`
	Estimated bool       `json:"estimated,omitempty"`
	Cat       string     `json:"cat"`
	Tech      string     `json:"tech"`
	Product   string     `json:"product"`
	Vendor    string     `json:"vendor,omitempty"`
	Match     []string   `json:"match,omitempty"`
	VMatch    []string   `json:"vmatch,omitempty"`
	Kinds     []string   `json:"kinds,omitempty"`
	Ubiq      bool       `json:"ubiq,omitempty"`
}

var srcRank = map[string]int{"certfr-ale": 0, "certfr-avi": 1, "certeu": 2, "ccb": 3, "certsante": 4, "kev": 5}

func srcName(id string) string {
	for _, s := range veilleSources {
		if s.ID == id {
			return s.Name
		}
	}
	return id
}

// prune : retire les éléments hors fenêtre. Appelant sous verrou.
func (v *veille) prune() {
	now := v.now()
	for k, r := range v.c.Raw {
		win := veilleWindow
		if r.Src == "certfr-ale" && !r.Closed {
			win = veilleAlerts
		}
		if now.Sub(r.Upd) > win+7*24*time.Hour || (now.Sub(r.Seen) > 45*24*time.Hour && now.Sub(r.Upd) > veilleWindow/2) {
			delete(v.c.Raw, k)
		}
	}
	if len(v.c.CVE) > 20000 {
		for k, c := range v.c.CVE {
			if now.Sub(c.At) > 200*24*time.Hour {
				delete(v.c.CVE, k)
			}
		}
	}
}

type uf struct{ p []int }

func (u *uf) find(i int) int {
	for u.p[i] != i {
		u.p[i] = u.p[u.p[i]]
		i = u.p[i]
	}
	return i
}
func (u *uf) union(a, b int) {
	if ra, rb := u.find(a), u.find(b); ra != rb {
		u.p[rb] = ra
	}
}

// items : vue fusionnée (mise en cache tant que rien ne change). Appelant sous verrou.
func (v *veille) items() []vItem {
	if !v.dirty && v.view != nil && v.now().Sub(v.viewAt) < 10*time.Minute {
		return v.view
	}
	now := v.now()
	var raws []*vRaw
	for _, r := range v.c.Raw {
		win := veilleWindow
		if r.Src == "certfr-ale" && !r.Closed {
			win = veilleAlerts
		}
		if now.Sub(r.Upd) <= win {
			raws = append(raws, r)
		}
	}
	// ajouts récents au catalogue KEV : éléments à part entière (fusionnés s'ils recoupent une alerte)
	for id, k := range v.c.KEV {
		t := parseWhen(k.Added)
		if t.IsZero() || now.Sub(t) > veilleKEVDays*24*time.Hour {
			continue
		}
		title := "Vulnérabilité activement exploitée"
		if k.Vendor != "" || k.Prod != "" {
			title += " dans " + strings.TrimSpace(k.Vendor+" "+k.Prod)
		}
		raws = append(raws, &vRaw{Src: "kev", Ref: id, Title: title, URL: "https://www.cisa.gov/known-exploited-vulnerabilities-catalog", Date: t, Upd: t, Sum: firstNonEmpty(k.Desc, k.Name), CVEs: []string{id}, Prods: []vProd{{Vendor: k.Vendor, Product: k.Prod}}})
	}
	sort.Slice(raws, func(i, j int) bool {
		if a, b := srcRank[raws[i].Src], srcRank[raws[j].Src]; a != b {
			return a < b
		}
		return raws[i].Ref < raws[j].Ref
	})
	u := &uf{p: make([]int, len(raws))}
	for i := range u.p {
		u.p[i] = i
	}
	owner := map[string]int{}
	link := func(key string, i int) {
		if j, ok := owner[key]; ok {
			u.union(j, i)
		} else {
			owner[key] = i
		}
	}
	for i, r := range raws {
		for _, c := range r.CVEs {
			link("cve:"+c, i)
		}
		if strings.HasPrefix(r.Ref, "CERTFR-") {
			link("ref:"+r.Ref, i)
		}
		for _, l := range r.Links {
			link("ref:"+l, i)
		}
	}
	// sans CVE : même produit précis, bulletins de CERT (pas les fiches « une CVE »), à 3 jours d'intervalle au plus.
	// Les technologies très répandues (noyau Linux, Windows…) ne sont jamais regroupées ainsi : trop de failles distinctes.
	keyOf := make([]string, len(raws))
	for i, r := range raws {
		if e := classifyText(r.Title); e != nil && len(e.Match) > 0 && !e.Ubiq && r.Src != "certsante" && r.Src != "kev" {
			keyOf[i] = e.Name
		}
	}
	for i, r := range raws {
		if len(r.CVEs) > 0 || keyOf[i] == "" {
			continue
		}
		for j, s := range raws {
			if i != j && keyOf[j] == keyOf[i] && math.Abs(r.Date.Sub(s.Date).Hours()) <= 72 {
				u.union(j, i)
			}
		}
	}
	groups := map[int][]*vRaw{}
	for i, r := range raws {
		root := u.find(i)
		groups[root] = append(groups[root], r)
	}
	out := make([]vItem, 0, len(groups))
	for _, g := range groups {
		out = append(out, v.mergeGroup(g))
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Upd != out[j].Upd {
			return out[i].Upd > out[j].Upd
		}
		return out[i].Score > out[j].Score
	})
	v.view, v.viewAt, v.dirty = out, now, false
	return out
}

func (v *veille) mergeGroup(g []*vRaw) vItem {
	sort.Slice(g, func(i, j int) bool {
		if a, b := srcRank[g[i].Src], srcRank[g[j].Src]; a != b {
			return a < b
		}
		return g[i].Upd.After(g[j].Upd)
	})
	lead := g[0]
	it := vItem{ID: lead.Src + ":" + lead.Ref, Title: lead.Title, Level: "vuln"}
	var date, upd time.Time
	cves := map[string]bool{}
	var cvl []string
	prodSeen := map[string]bool{}
	var prodText []string
	scada := false
	for _, r := range g {
		switch {
		case r.Src == "certfr-ale":
			it.Level = "alerte"
			it.Closed = r.Closed
		case strings.HasPrefix(r.Src, "certfr") && it.Level != "alerte":
			it.Level = "avis"
		}
		if date.IsZero() || (!r.Date.IsZero() && r.Date.Before(date)) {
			date = r.Date
		}
		if r.Upd.After(upd) {
			upd = r.Upd
		}
		it.Sources = append(it.Sources, vSrcRef{Src: r.Src, Name: srcName(r.Src), Ref: displayRef(r), URL: r.URL, Date: r.Date.Format("2006-01-02")})
		for _, c := range r.CVEs {
			if !cves[c] {
				cves[c] = true
				cvl = append(cvl, c)
			}
		}
		for _, p := range r.Prods {
			lbl := strings.TrimSpace(p.Vendor + " " + p.Product)
			if lbl != "" && !prodSeen[strings.ToLower(lbl)] && len(it.Prods) < 10 {
				prodSeen[strings.ToLower(lbl)] = true
				it.Prods = append(it.Prods, lbl)
				prodText = append(prodText, lbl)
			}
			scada = scada || p.SCADA
		}
		if len(it.Affected) == 0 && len(r.Affected) > 0 {
			it.Affected = r.Affected
		}
		if len(it.Risks) == 0 && len(r.Risks) > 0 {
			it.Risks = r.Risks
		}
		if it.Summary == "" && r.Sum != "" {
			it.Summary = r.Sum
		}
		if exploitedText(r.Title + ". " + r.Sum) {
			it.Exploited = true
		}
		if strings.HasPrefix(strings.ToLower(r.Title), "[màj]") || strings.HasPrefix(strings.ToLower(r.Title), "[maj]") {
			it.Updated = true
		}
	}
	// titre en français de préférence (CERT-FR, CERT Santé), sinon la source la mieux classée
	for _, r := range g {
		if strings.HasPrefix(r.Src, "certfr") {
			it.Title = r.Title
			break
		}
	}
	if !strings.HasPrefix(lead.Src, "certfr") {
		for _, r := range g {
			if r.Src == "certsante" && len(g) > 1 && lead.Src == "kev" {
				it.Title = r.Title
				break
			}
		}
	}
	it.Title = strings.TrimSpace(reMaj.ReplaceAllString(it.Title, ""))
	it.Date, it.Upd = date.Format("2006-01-02"), upd.Format("2006-01-02")
	sortCVEs(cvl)
	it.NCVE = len(cvl)
	var best float64
	for i, c := range cvl {
		cv := vCVEView{ID: c}
		if k, ok := v.c.KEV[c]; ok {
			cv.KEV = true
			it.KEV = true
			it.Ransom = it.Ransom || k.Ransom
		}
		if s := v.c.CVE[c]; s != nil && s.Score > 0 {
			cv.Score, cv.Sev, cv.Vector = s.Score, s.Sev, s.Vector
			it.CVSSKnown++
			if s.Score > best {
				best = s.Score
			}
		}
		if i < 80 {
			it.CVEs = append(it.CVEs, cv)
		}
	}
	it.CVSS = best
	// classement
	text := it.Title + " " + strings.Join(prodText, " ")
	e := classifyText(it.Title)
	if e == nil {
		e = classifyText(text)
	}
	if e != nil {
		it.Cat, it.Tech, it.Product, it.Vendor = e.Cat, e.Tech, e.Name, e.Vendor
		it.Match, it.VMatch, it.Kinds, it.Ubiq = e.Match, e.VMatch, e.Kinds, e.Ubiq
		if len(it.Match) == 0 && len(it.Prods) > 0 { // éditeur connu, produit précis repris de l'avis
			it.Product = it.Prods[0]
			it.Match = motsProduit(stripVendor(it.Prods[0], e.Vendor))
		}
	} else {
		it.Cat, it.Tech = catAutre, "Logiciel / équipement"
		name := ""
		if len(g[0].Prods) > 0 {
			name = strings.TrimSpace(g[0].Prods[0].Vendor + " " + g[0].Prods[0].Product)
			it.Vendor = g[0].Prods[0].Vendor
		}
		if name == "" {
			name = productFromTitle(it.Title)
		}
		it.Product = name
		it.Match = motsProduit(stripVendor(name, it.Vendor))
		if it.Vendor != "" {
			it.VMatch = motsProduit(it.Vendor)
		}
	}
	if scada {
		it.Cat = catOT
	}
	it.Score, it.Basis, it.Estimated = scoreItem(it)
	it.Sev = sevLabel(it.Score)
	return it
}

func stripVendor(name, vendor string) string {
	if vendor != "" && strings.HasPrefix(strings.ToLower(name), strings.ToLower(vendor)) {
		if rest := strings.TrimSpace(name[len(vendor):]); rest != "" {
			return rest
		}
	}
	return name
}

var reDans = regexp.MustCompile(`(?i)(?:dans|in|affecting|affecte)\s+(?:les?\s+|la\s+|l'|le\s+produit\s+)?(.+)$`)

func productFromTitle(t string) string {
	if m := reDans.FindStringSubmatch(t); m != nil {
		return cleanText(m[1], 80)
	}
	if i := strings.Index(t, " - "); i > 0 {
		return strings.TrimSpace(t[:i])
	}
	return cleanText(t, 60)
}

func displayRef(r *vRaw) string {
	switch {
	case strings.HasPrefix(r.Ref, "CERTFR-"), strings.HasPrefix(r.Ref, "CERT-EU-"), r.Src == "kev":
		return r.Ref
	case len(r.CVEs) == 1:
		return r.CVEs[0]
	}
	return ""
}

// scoreItem : note sur 10. Base : CVSS le plus élevé des CVE de l'alerte (NVD) ;
// +1 si exploitation active (KEV), +0,5 si rançongiciel ; plancher 8 pour une alerte CERT-FR ouverte.
// Sans CVSS connu : estimation d'après la nature du risque, signalée comme telle.
func scoreItem(it vItem) (float64, string, bool) {
	var parts []string
	s, est := it.CVSS, false
	if s > 0 {
		parts = append(parts, fmt.Sprintf("CVSS max %.1f", s))
		if it.NCVE > 1 {
			parts[0] += fmt.Sprintf(" (%d/%d CVE notées)", it.CVSSKnown, it.NCVE)
		}
	} else {
		est = true
		s = estimate(strings.ToLower(it.Title + " " + strings.Join(it.Risks, " ") + " " + it.Summary))
		parts = append(parts, fmt.Sprintf("estimée %.1f d'après le type de risque (CVSS non encore publié)", s))
	}
	if it.KEV {
		s += 1
		parts = append(parts, "+1 exploitation active (CISA KEV)")
	} else if it.Exploited {
		s += 1
		parts = append(parts, "+1 exploitation active signalée par la source")
	}
	if it.Ransom {
		s += 0.5
		parts = append(parts, "+0,5 utilisée par des rançongiciels")
	}
	if it.Level == "alerte" && !it.Closed && s < 8 {
		s = 8
		parts = append(parts, "plancher 8 : alerte CERT-FR en cours")
	}
	if s > 10 {
		s = 10
	}
	return math.Round(s*10) / 10, strings.Join(parts, " · "), est
}

// exploitedText : la source signale une exploitation active (en écartant « no exploitation… »)
func exploitedText(t string) bool {
	for _, loc := range reExploit.FindAllStringIndex(t, -1) {
		if !reNegate.MatchString(t[:loc[0]]) {
			return true
		}
	}
	return false
}

func estimate(t string) float64 {
	switch {
	case strings.Contains(t, "exécution de code arbitraire à distance") || strings.Contains(t, "remote code execution") || reRCE.MatchString(t):
		return 8.8
	case strings.Contains(t, "élévation de privilèges") || strings.Contains(t, "privilege escalation") || strings.Contains(t, "elevation of privilege"):
		return 7.2
	case strings.Contains(t, "exécution de code arbitraire") || strings.Contains(t, "code execution"):
		return 7.5
	case strings.Contains(t, "contournement") || strings.Contains(t, "bypass"):
		return 6.5
	case strings.Contains(t, "injection") || strings.Contains(t, "xss") || strings.Contains(t, "falsification"):
		return 6.1
	case strings.Contains(t, "déni de service") || strings.Contains(t, "denial of service"):
		return 6.0
	case strings.Contains(t, "confidentialité") || strings.Contains(t, "information disclosure") || strings.Contains(t, "fuite"):
		return 5.5
	}
	return 5.0
}

func sevLabel(s float64) string {
	switch {
	case s >= 9:
		return "Critique"
	case s >= 7:
		return "Élevée"
	case s >= 4:
		return "Moyenne"
	}
	return "Faible"
}

// ---------- état exposé à l'interface ----------

type vSrcView struct {
	ID    string    `json:"id"`
	Name  string    `json:"name"`
	Home  string    `json:"home"`
	OK    bool      `json:"ok"`
	Err   string    `json:"err,omitempty"`
	Count int       `json:"count"`
	At    time.Time `json:"at"`
}

func (v *veille) state() map[string]any {
	v.mu.Lock()
	defer v.mu.Unlock()
	items := v.items()
	srcs := make([]vSrcView, 0, len(veilleSources))
	for _, s := range veilleSources {
		sv := vSrcView{ID: s.ID, Name: s.Name, Home: s.Home}
		if st := v.c.Src[s.ID]; st != nil {
			sv.OK, sv.Err, sv.Count, sv.At = st.OK, st.Err, st.Count, st.At
		}
		srcs = append(srcs, sv)
	}
	var next time.Time
	if !v.c.LastRun.IsZero() {
		next = v.c.LastRun.Add(veilleEvery)
	}
	return map[string]any{
		"enabled": v.c.Enabled == nil || *v.c.Enabled, "running": v.running,
		"lastRun": v.c.LastRun, "nextRun": next, "now": v.now(),
		"sources": srcs, "items": items, "nvdPending": len(v.queue),
	}
}

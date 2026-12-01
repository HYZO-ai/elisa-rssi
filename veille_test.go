package main

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

var vNow = time.Date(2026, 11, 24, 10, 0, 0, 0, time.UTC)

// faux Internet : chaque hôte autorisé est servi par le même serveur TLS de test
func fakeNet(t *testing.T, h http.HandlerFunc) (*http.Client, *int32) {
	var hits int32
	ts := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { atomic.AddInt32(&hits, 1); h(w, r) }))
	t.Cleanup(ts.Close)
	addr := ts.Listener.Addr().String()
	tr := &http.Transport{
		DialContext: func(ctx context.Context, n, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, n, addr)
		},
		TLSClientConfig: &tls.Config{InsecureSkipVerify: true},
	}
	cl := veilleClient()
	cl.Transport = tr
	return cl, &hits
}

const rssHead = `<?xml version='1.0' encoding='UTF-8'?><rss version="2.0"><channel><title>t</title>`

func rss(items ...string) string { return rssHead + strings.Join(items, "") + `</channel></rss>` }
func item(title, link, desc, date string) string {
	return fmt.Sprintf(`<item><title>%s</title><link>%s</link><description>%s</description><guid>%s</guid><pubDate>%s</pubDate></item>`, title, link, desc, link, date)
}

func fixtures(w http.ResponseWriter, r *http.Request) {
	p := r.Host + r.URL.Path
	switch {
	case p == "cert.cyber.gouv.fr/alerte/feed/":
		fmt.Fprint(w, rss(
			item("Vulnérabilité dans Apple Mac OS X (24 juillet 2015)", "https://www.cert.cyber.gouv.fr/alerte/CERTFR-2015-ALE-009/", "vieux", "Fri, 24 Jul 2015 00:00:00 +0000"),
			item("Vulnérabilité dans Oracle Java SE (18 novembre 2026)", "https://www.cert.cyber.gouv.fr/alerte/CERTFR-2026-ALE-016/", "java", "Wed, 18 Nov 2026 00:00:00 +0000"),
			item("Multiples vulnérabilités dans F5 NGINX (18 novembre 2026)", "https://www.cert.cyber.gouv.fr/alerte/CERTFR-2026-ALE-017/", "nginx", "Wed, 18 Nov 2026 00:00:00 +0000"),
			item("Incident de sécurité ciblant les contrôleurs à distance des installations de réfrigération (12 octobre 2026)", "https://www.cert.cyber.gouv.fr/alerte/CERTFR-2026-ALE-012/", "froid", "Mon, 12 Oct 2026 00:00:00 +0000"),
		))
	case p == "www.cert.cyber.gouv.fr/alerte/CERTFR-2026-ALE-016/json/":
		fmt.Fprint(w, `{"title":"Vulnérabilité dans Oracle Java SE","summary":"Le 17 novembre 2026, Oracle a publié…","closed_at":null,
		"cves":[{"name":"CVE-2026-114938","url":"x"}],"risks":[{"description":"Déni de service à distance"},{"description":"Exécution de code arbitraire à distance"}],
		"affected_systems":[{"description":"Oracle Java SE version 21.0.13.0.3","product":{"name":"Java SE","vendor":{"name":"Oracle","scada":false}}}],
		"revisions":[{"description":"Version initiale","revision_date":"2026-11-18T00:00:00.000000"}],
		"links":[{"title":"Avis CERT-FR CERTFR-2026-AVI-1562 du 18 novembre 2026","url":" /avis/CERTFR-2026-AVI-1562/ "}]}`)
	case p == "www.cert.cyber.gouv.fr/alerte/CERTFR-2026-ALE-017/json/":
		fmt.Fprint(w, `{"title":"Multiples vulnérabilités dans F5 NGINX","summary":"nginx","closed_at":null,"cves":[{"name":"CVE-2026-123007"},{"name":"CVE-2026-123008"}],
		"risks":[{"description":"Exécution de code arbitraire à distance"}],"affected_systems":[{"description":"NGINX Open Source 1.29","product":{"name":"NGINX","vendor":{"name":"F5","scada":false}}}],"revisions":[],"links":[]}`)
	case p == "www.cert.cyber.gouv.fr/alerte/CERTFR-2026-ALE-012/json/":
		fmt.Fprint(w, `{"title":"Incident de sécurité ciblant les contrôleurs à distance des installations de réfrigération","summary":"froid","closed_at":"2026-11-01","cves":[],"risks":[{"description":"Atteinte à l'intégrité des données"}],"affected_systems":[],"revisions":[],"links":[]}`)
	case p == "cert.cyber.gouv.fr/avis/feed/":
		fmt.Fprint(w, rss(item("Multiples vulnérabilités dans Oracle Java SE (18 novembre 2026)", "https://www.cert.cyber.gouv.fr/avis/CERTFR-2026-AVI-1562/", "avis java", "Wed, 18 Nov 2026 00:00:00 +0000")))
	case p == "www.cert.cyber.gouv.fr/avis/CERTFR-2026-AVI-1562/json/":
		fmt.Fprint(w, `{"title":"Multiples vulnérabilités dans Oracle Java SE","summary":"avis","closed_at":null,"cves":[{"name":"CVE-2026-114938"},{"name":"CVE-2026-100001"}],"risks":[],"affected_systems":[],"revisions":[],"links":[]}`)
	case p == "cyberveille.esante.gouv.fr/alertes-et-vulnerabilites/rss.xml":
		fmt.Fprint(w, rss(
			item("GLPI - CVE-2026-139990", "https://cyberveille.esante.gouv.fr/alertes/glpi-cve-2026-139990", "Il s'agit d'une vulnérabilité dans &lt;b&gt;GLPI&lt;/b&gt;", "Tue, 23 Nov 2026 03:10:07 +0000"),
			item("Oracle - CVE-2026-114938", "https://cyberveille.esante.gouv.fr/alertes/oracle-cve-2026-114938", "Java", "Tue, 18 Nov 2026 03:10:07 +0000"),
		))
	case p == "ccb.belgium.be/advisories.xml":
		fmt.Fprint(w, rss(item("Warning: Critical vulnerabilities in OpenSSH (CVE-2026-777777), Patch Immediately!", "https://ccb.belgium.be/advisories/warning-openssh", "Fix CVE-2026-777777", "Mon, 22 Nov 2026 10:00:00 +0100")))
	case p == "cert.europa.eu/publications/security-advisories-rss":
		fmt.Fprint(w, rss(item("2026-021: High Severity Vulnerability in Java SE and OpenJDK", "\n   https://cert.europa.eu/publications/security-advisories/2026-021/\n  ", "fixes for CVE-2026-114938", "Wed, 18 Nov 2026 10:11:05 CET")))
	case p == "cert.europa.eu/publications/security-advisories/2026-021/json/":
		fmt.Fprint(w, `{"title":"High Severity Vulnerability in Java SE and OpenJDK","description":"desc","content_markdown":"CVE-2026-114938 and CVE-2026-114938"}`)
	case p == "www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json":
		fmt.Fprint(w, `{"vulnerabilities":[{"cveID":"CVE-2026-123007","vendorProject":"F5","product":"NGINX","vulnerabilityName":"NGINX RCE","dateAdded":"2026-11-20","shortDescription":"x","knownRansomwareCampaignUse":"Known"},
		{"cveID":"CVE-2026-555555","vendorProject":"Microsoft","product":"Exchange Server","vulnerabilityName":"Exchange","dateAdded":"2026-11-21","shortDescription":"exchange exploited","knownRansomwareCampaignUse":"Unknown"},
		{"cveID":"CVE-2020-0001","vendorProject":"Old","product":"Old","dateAdded":"2021-01-01"}]}`)
	case p == "services.nvd.nist.gov/rest/json/cves/2.0":
		scores := map[string]string{"CVE-2026-114938": "8.1", "CVE-2026-123007": "9.8", "CVE-2026-100001": "5.3"}
		s, ok := scores[r.URL.Query().Get("cveId")]
		if !ok {
			fmt.Fprint(w, `{"totalResults":0,"vulnerabilities":[]}`)
			return
		}
		fmt.Fprintf(w, `{"vulnerabilities":[{"cve":{"metrics":{"cvssMetricV31":[{"type":"Secondary","cvssData":{"baseScore":%s,"vectorString":"CVSS:3.1/AV:N","baseSeverity":"HIGH"}}]}}}]}`, s)
	case p == "cert.cyber.gouv.fr/evil":
		http.Redirect(w, r, "https://attacker.example/x", 302)
	default:
		http.NotFound(w, r)
	}
}

func newTestVeille(t *testing.T) *veille {
	v := newVeille(t.TempDir())
	v.client, _ = fakeNet(t, fixtures)
	v.now = func() time.Time { return vNow }
	v.gap, v.nvdGap = 0, time.Millisecond
	return v
}

func findItem(items []vItem, sub string) *vItem {
	for i := range items {
		if strings.Contains(items[i].Title, sub) {
			return &items[i]
		}
	}
	return nil
}

func TestVeilleCollectMergeScore(t *testing.T) {
	v := newTestVeille(t)
	v.run(context.Background())
	for _, s := range veilleSources {
		if st := v.c.Src[s.ID]; st == nil || !st.OK {
			t.Fatalf("source %s en erreur : %+v", s.ID, st)
		}
	}
	// enrichissement NVD
	ctx, cancel := context.WithCancel(context.Background())
	go v.nvdLoop(ctx)
	deadline := time.Now().Add(5 * time.Second)
	for {
		v.mu.Lock()
		n := len(v.queue)
		v.mu.Unlock()
		if n == 0 || time.Now().After(deadline) {
			break
		}
		time.Sleep(5 * time.Millisecond)
	}
	time.Sleep(20 * time.Millisecond)
	cancel()
	v.mu.Lock()
	v.dirty = true
	items := v.items()
	v.mu.Unlock()

	if findItem(items, "Mac OS X") != nil {
		t.Fatal("alerte de 2015 conservée")
	}
	java := findItem(items, "Java SE")
	if java == nil {
		t.Fatal("alerte Java absente")
	}
	if java.Level != "alerte" || len(java.Sources) != 4 { // ALE + AVI + CERT-EU + CERT Santé
		t.Fatalf("fusion Java : niveau %s, %d sources %+v", java.Level, len(java.Sources), java.Sources)
	}
	if java.Title != "Vulnérabilité dans Oracle Java SE" || java.Date != "2026-11-18" {
		t.Fatalf("titre/date : %q %s", java.Title, java.Date)
	}
	if java.CVSS != 8.1 || java.Score != 8.1 || java.Cat != catWeb || java.Product != "Oracle Java SE / OpenJDK" || !java.Ubiq {
		t.Fatalf("java : %+v", java)
	}
	ng := findItem(items, "NGINX")
	if ng == nil || !ng.KEV || !ng.Ransom || ng.Score != 10 || ng.Product != "F5 NGINX" || ng.Sev != "Critique" {
		t.Fatalf("nginx : %+v", ng)
	}
	if strings.Contains(strings.Join(ng.Match, ","), "nginx") == false {
		t.Fatalf("mots de rapprochement nginx : %v", ng.Match)
	}
	ex := findItem(items, "Exchange")
	if ex == nil || ex.Level != "vuln" || !ex.KEV || ex.Cat != catCollab {
		t.Fatalf("KEV récent Exchange : %+v", ex)
	}
	if findItem(items, "Old Old") != nil {
		t.Fatal("ancienne entrée KEV affichée")
	}
	ssh := findItem(items, "OpenSSH")
	if ssh == nil || ssh.Cat != catProto || !ssh.Estimated || strings.HasPrefix(ssh.Title, "Warning") || strings.Contains(ssh.Title, "Patch") {
		t.Fatalf("openssh : %+v", ssh)
	}
	froid := findItem(items, "réfrigération")
	if froid == nil || froid.Cat != catOT || !froid.Closed || froid.Score >= 8 {
		t.Fatalf("réfrigération : %+v", froid)
	}
	glpi := findItem(items, "GLPI")
	if glpi == nil || glpi.Product != "GLPI" || glpi.Cat != catApps {
		t.Fatalf("glpi : %+v", glpi)
	}
	// cache persistant
	if _, err := os.Stat(filepath.Join(v.dir, "veille_cache.json")); err != nil {
		t.Fatal(err)
	}
	v2 := newVeille(v.dir)
	v2.now = v.now
	v2.mu.Lock()
	n2 := len(v2.items())
	v2.mu.Unlock()
	if n2 != len(items) {
		t.Fatalf("rechargement : %d au lieu de %d", n2, len(items))
	}
}

func TestVeilleSecondRunUsesCache(t *testing.T) {
	v := newVeille(t.TempDir())
	cl, hits := fakeNet(t, fixtures)
	v.client, v.now, v.gap = cl, func() time.Time { return vNow }, 0
	v.run(context.Background())
	first := atomic.LoadInt32(hits)
	v.run(context.Background())
	second := atomic.LoadInt32(hits) - first
	// 2e passage : flux seulement (6) + alerte ouverte non revérifiée (détail < 12 h) → pas de JSON
	if second > 6 {
		t.Fatalf("2e collecte : %d requêtes (détails redemandés ?)", second)
	}
}

func TestVeilleOutboundRestrictions(t *testing.T) {
	v := newTestVeille(t)
	for _, bad := range []string{"http://cert.cyber.gouv.fr/alerte/feed/", "https://attacker.example/", "https://127.0.0.1/", "https://cert.cyber.gouv.fr:8443/", "https://user:pw@cert.cyber.gouv.fr/", "file:///etc/passwd"} {
		if _, err := v.get(context.Background(), bad, 1<<20); err == nil {
			t.Fatalf("destination acceptée : %s", bad)
		}
	}
	if _, err := v.get(context.Background(), "https://cert.cyber.gouv.fr/evil", 1<<20); err == nil || !strings.Contains(err.Error(), "redirection refusée") {
		t.Fatalf("redirection hors liste acceptée : %v", err)
	}
	if _, err := v.get(context.Background(), "https://cert.cyber.gouv.fr/alerte/feed/", 10); err == nil {
		t.Fatal("limite de taille ignorée")
	}
	if safeLink("javascript:alert(1)") != "" || safeLink("https://evil.example/") != "" || safeLink(" https://cert.cyber.gouv.fr/a/ ") == "" {
		t.Fatal("filtrage des liens")
	}
	u, _ := url.Parse("https://services.nvd.nist.gov/rest/json/cves/2.0?cveId=CVE-2024-1")
	if !veilleURLAllowed(u) {
		t.Fatal("NVD refusé")
	}
}

func TestVeilleRefreshThrottleAndToggle(t *testing.T) {
	v := newTestVeille(t)
	v.c.LastRun = vNow.Add(-10 * time.Second)
	if err := v.requestRefresh(); err == nil {
		t.Fatal("actualisation trop rapprochée acceptée")
	}
	v.c.LastRun = vNow.Add(-5 * time.Minute)
	if err := v.requestRefresh(); err != nil {
		t.Fatal(err)
	}
	v.setEnabled(false)
	if newVeille(v.dir).enabled() {
		t.Fatal("désactivation non persistée")
	}
}

func TestParseNVDAndClassify(t *testing.T) {
	s, vec, sev, err := parseNVD([]byte(`{"vulnerabilities":[{"cve":{"metrics":{"cvssMetricV2":[{"type":"Primary","cvssData":{"baseScore":5}}],"cvssMetricV31":[{"type":"Secondary","cvssData":{"baseScore":7.5,"vectorString":"A","baseSeverity":"HIGH"}},{"type":"Primary","cvssData":{"baseScore":6.1,"vectorString":"B","baseSeverity":"MEDIUM"}}]}}}]}`))
	if err != nil || s != 6.1 || vec != "B" || sev != "MEDIUM" {
		t.Fatalf("NVD : %v %v %v %v", s, vec, sev, err)
	}
	cases := map[string]string{
		"Multiples vulnérabilités dans F5 NGINX":                        "F5 NGINX",
		"[MàJ] Vulnérabilité dans OpenSSH":                              "OpenSSH",
		"[Màj] Multiples vulnérabilités dans PHP":                       "PHP",
		"Multiples vulnérabilités dans Citrix NetScaler ADC et Gateway": "Citrix NetScaler ADC / Gateway",
		"Multiples vulnérabilités dans Microsoft Sharepoint":            "Microsoft SharePoint",
		"Vulnérabilité dans Microsoft Windows":                          "Microsoft Windows",
		"Multiples vulnérabilités dans Ivanti Connect Secure (ICS)":     "Ivanti Connect Secure / EPMM",
		"Vulnérabilité dans FortiOS":                                    "FortiOS / FortiGate",
		"Multiples vulnérabilités dans le noyau Linux d'Ubuntu":         "Distribution Linux",
		"Samba - CVE-2026-125628":                                       "Samba",
		"Unauthorized access in a community message board":              "",
	}
	for title, want := range cases {
		e := classifyText(title)
		got := ""
		if e != nil {
			got = e.Name
		}
		if got != want {
			t.Errorf("%q → %q, attendu %q", title, got, want)
		}
	}
	for txt, want := range map[string]bool{
		"GeoServer Patches Critical CVEs Amid Active Unauthenticated RCE Exploitation":                                           true,
		"Cette vulnérabilité est activement exploitée.":                                                                          true,
		"While researchers demonstrated it, no exploitation in the wild has been reported yet. No active exploitation is known.": false,
		"Le CERT-FR n'a pas connaissance d'une exploitation active.":                                                             false,
	} {
		if exploitedText(txt) != want {
			t.Errorf("exploitation %q : attendu %v", txt, want)
		}
	}
	if est := estimate("exécution de code arbitraire à distance"); est != 8.8 {
		t.Fatal(est)
	}
	if est := estimate("ressource source force"); est != 5.0 {
		t.Fatalf("faux positif RCE : %v", est)
	}
}

func FuzzParseRSS(f *testing.F) {
	f.Add([]byte(rss(item("a", "https://cert.cyber.gouv.fr/x", "d", "Mon, 2 Jan 2006 15:04:05 -0700"))))
	f.Add([]byte(`<rss><channel><item><title>&eacute;&#x41;</title></item>`))
	f.Fuzz(func(t *testing.T, b []byte) {
		items, _ := parseRSS(b)
		for _, it := range items {
			_ = uniqCVEs(it.Title, it.Desc)
			_ = parseWhen(it.Date)
		}
	})
}

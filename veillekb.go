package main

// Base de classement des alertes : produit → technologie, catégorie et mots-clés de rapprochement
// avec l'inventaire du client (cartographie, profil, technologies déclarées). L'ordre compte :
// les entrées spécifiques passent avant les entrées génériques d'un même éditeur.

import (
	"regexp"
	"strings"
)

const (
	catReseau = "Réseau & sécurité périmétrique"
	catOS     = "Systèmes d'exploitation"
	catProto  = "Protocoles & accès distant"
	catWeb    = "Serveurs web & middleware"
	catApps   = "Applications web & métier"
	catVirt   = "Virtualisation & cloud"
	catCollab = "Messagerie & collaboration"
	catPoste  = "Postes de travail & bureautique"
	catDB     = "Bases de données"
	catIAM    = "Identité & accès"
	catSecu   = "Sécurité, supervision & sauvegarde"
	catDev    = "Développement & CI/CD"
	catOT     = "Industriel & IoT"
	catAutre  = "Autre"
)

type kbEntry struct {
	re     *regexp.Regexp
	Vendor string
	Name   string
	Tech   string
	Cat    string
	Match  []string // présence du produit dans l'inventaire → « Concerné »
	VMatch []string // présence de l'éditeur seulement → « À vérifier »
	Kinds  []string // types d'équipement de la cartographie qui laissent supposer le produit → « À vérifier »
	Ubiq   bool     // technologie très répandue : jamais « Non concerné » sans exclusion explicite
}

func kb(re, vendor, name, tech, cat string, match, vmatch, kinds []string, ubiq bool) kbEntry {
	return kbEntry{regexp.MustCompile(`(?i)` + re), vendor, name, tech, cat, match, vmatch, kinds, ubiq}
}

type L = []string

var veilleKB = []kbEntry{
	// --- conteneurs / orchestration avant serveurs web (ingress-nginx) ---
	kb(`kubernetes|\bk8s\b|kubelet|ingress-nginx|openshift`, "CNCF", "Kubernetes / OpenShift", "Orchestration de conteneurs", catVirt, L{"kubernetes", "k8s", "openshift", "rancher", "aks", "eks", "gke"}, nil, nil, false),
	kb(`\bdocker\b|containerd|\brunc\b|podman`, "Docker", "Docker / containerd", "Moteur de conteneurs", catVirt, L{"docker", "containerd", "podman"}, nil, nil, false),
	// --- réseau & périmètre ---
	kb(`fortios|fortigate|fortiproxy|fortiswitchmanager`, "Fortinet", "FortiOS / FortiGate", "Pare-feu / VPN", catReseau, L{"fortigate", "fortios", "fortiproxy"}, L{"fortinet"}, nil, false),
	kb(`fortiweb`, "Fortinet", "FortiWeb", "Pare-feu applicatif (WAF)", catReseau, L{"fortiweb"}, L{"fortinet"}, nil, false),
	kb(`fortimanager|fortianalyzer`, "Fortinet", "FortiManager / FortiAnalyzer", "Administration centralisée", catReseau, L{"fortimanager", "fortianalyzer"}, L{"fortinet"}, nil, false),
	kb(`forticlient|fortiems`, "Fortinet", "FortiClient / EMS", "Client VPN / EDR", catPoste, L{"forticlient", "fortiems"}, L{"fortinet"}, nil, false),
	kb(`fortimail|fortisiem|fortinac|fortisandbox|fortivoice|fortirecorder|fortiswitch|fortiap|fortiauthenticator|fortinet`, "Fortinet", "Produits Fortinet", "Sécurité réseau", catReseau, nil, L{"fortinet", "forti"}, nil, false),
	kb(`pan-os|globalprotect|palo alto|prisma access|cortex xdr`, "Palo Alto Networks", "PAN-OS / GlobalProtect", "Pare-feu / VPN", catReseau, L{"palo alto", "pan-os", "globalprotect", "paloalto"}, nil, nil, false),
	kb(`cisco (asa|firepower|ftd|secure firewall)|adaptive security appliance|anyconnect|secure client`, "Cisco", "Cisco ASA / FTD", "Pare-feu / VPN", catReseau, L{"asa", "firepower", "ftd", "anyconnect"}, L{"cisco"}, nil, false),
	kb(`ios xe|ios xr|cisco ios|nx-os|catalyst|nexus|meraki|cisco.{0,30}(routeur|router|commutateur|switch)`, "Cisco", "Cisco IOS / IOS XE", "Routeurs & commutateurs", catReseau, L{"ios xe", "catalyst", "nexus", "nx-os", "meraki"}, L{"cisco"}, L{"Routeur", "Switch"}, false),
	kb(`webex`, "Cisco", "Cisco Webex", "Visioconférence", catCollab, L{"webex"}, L{"cisco"}, nil, false),
	kb(`\bcisco\b`, "Cisco", "Produits Cisco", "Équipements Cisco", catReseau, nil, L{"cisco"}, nil, false),
	kb(`netscaler|citrix adc|citrix gateway`, "Citrix", "Citrix NetScaler ADC / Gateway", "Passerelle d'accès / répartiteur", catReseau, L{"netscaler", "citrix adc", "citrix gateway"}, L{"citrix"}, nil, false),
	kb(`ivanti|pulse secure|connect secure|policy secure|\bepmm\b|mobileiron`, "Ivanti", "Ivanti Connect Secure / EPMM", "VPN SSL / gestion de flotte mobile", catReseau, L{"ivanti", "pulse secure", "connect secure", "mobileiron"}, nil, nil, false),
	kb(`sonicwall|sonicos`, "SonicWall", "SonicWall", "Pare-feu / VPN SSL", catReseau, L{"sonicwall", "sonicos"}, nil, nil, false),
	kb(`junos|juniper`, "Juniper", "Juniper Junos", "Routeurs / pare-feu", catReseau, L{"junos", "juniper", "srx"}, nil, nil, false),
	kb(`check ?point`, "Check Point", "Check Point", "Pare-feu / VPN", catReseau, L{"check point", "checkpoint"}, nil, nil, false),
	kb(`stormshield`, "Stormshield", "Stormshield SNS", "Pare-feu", catReseau, L{"stormshield"}, nil, nil, false),
	kb(`watchguard|firebox`, "WatchGuard", "WatchGuard Firebox", "Pare-feu / VPN", catReseau, L{"watchguard", "firebox"}, nil, nil, false),
	kb(`zyxel`, "Zyxel", "Zyxel", "Pare-feu / équipements réseau", catReseau, L{"zyxel"}, nil, nil, false),
	kb(`sophos (firewall|xg|utm)`, "Sophos", "Sophos Firewall", "Pare-feu", catReseau, L{"sophos firewall", "sophos xg", "sophos utm"}, L{"sophos"}, nil, false),
	kb(`big-?ip|f5 big`, "F5", "F5 BIG-IP", "Répartiteur de charge / WAF", catReseau, L{"big-ip", "bigip"}, L{"f5"}, nil, false),
	kb(`barracuda`, "Barracuda", "Barracuda", "Sécurité messagerie / réseau", catReseau, L{"barracuda"}, nil, nil, false),
	kb(`aruba|clearpass`, "HPE Aruba", "HPE Aruba / ClearPass", "Wi-Fi / commutateurs / NAC", catReseau, L{"aruba", "arubaos", "clearpass"}, L{"hpe"}, nil, false),
	kb(`mikrotik|routeros`, "MikroTik", "MikroTik RouterOS", "Routeurs", catReseau, L{"mikrotik", "routeros"}, nil, nil, false),
	kb(`ubiquiti|\bunifi\b`, "Ubiquiti", "Ubiquiti UniFi", "Wi-Fi / réseau", catReseau, L{"ubiquiti", "unifi"}, nil, nil, false),
	kb(`tp-?link|d-?link|netgear`, "", "Équipements réseau grand public", "Routeurs / points d'accès", catReseau, L{"tp-link", "d-link", "netgear"}, nil, nil, false),
	kb(`squid`, "Squid", "Squid", "Proxy web", catReseau, L{"squid"}, nil, L{"Pare-feu"}, false),
	// --- serveurs web & middleware ---
	kb(`nginx`, "F5", "F5 NGINX", "Serveur web / reverse proxy", catWeb, L{"nginx"}, L{"f5"}, nil, false),
	kb(`tomcat`, "Apache", "Apache Tomcat", "Serveur d'applications Java", catWeb, L{"tomcat"}, L{"apache"}, nil, false),
	kb(`apache http|httpd|apache2`, "Apache", "Apache HTTP Server", "Serveur web", catWeb, L{"apache", "httpd"}, nil, nil, false),
	kb(`log4j`, "Apache", "Apache Log4j", "Bibliothèque de journalisation Java", catWeb, L{"log4j"}, nil, nil, true),
	kb(`struts|activemq|kafka|solr|apache (ofbiz|airflow|superset|cxf|camel)`, "Apache", "Composant Apache", "Middleware applicatif", catWeb, L{"struts", "activemq", "kafka", "solr", "ofbiz", "airflow", "superset", "camel"}, L{"apache"}, nil, false),
	kb(`\biis\b|internet information services`, "Microsoft", "Microsoft IIS", "Serveur web", catWeb, L{"iis"}, L{"microsoft"}, nil, false),
	kb(`\bphp\b`, "PHP Group", "PHP", "Langage / moteur web", catWeb, L{"php"}, nil, L{"Application"}, true),
	kb(`java se|openjdk|\bjdk\b|\bjre\b|graalvm|oracle java|java runtime`, "Oracle", "Oracle Java SE / OpenJDK", "Environnement d'exécution Java", catWeb, L{"java", "jdk", "jre", "openjdk"}, nil, L{"Application", "Serveur"}, true),
	kb(`spring (framework|boot|cloud)`, "VMware / Broadcom", "Spring Framework", "Framework Java", catWeb, L{"spring"}, nil, nil, true),
	kb(`node\.?js`, "OpenJS", "Node.js", "Moteur JavaScript serveur", catWeb, L{"node.js", "nodejs"}, nil, nil, false),
	kb(`\bpython\b`, "PSF", "Python", "Langage / interpréteur", catWeb, L{"python"}, nil, nil, true),
	kb(`weblogic|oracle fusion|e-business suite|peoplesoft`, "Oracle", "Oracle WebLogic / applications", "Middleware Oracle", catWeb, L{"weblogic", "e-business suite", "peoplesoft"}, L{"oracle"}, nil, false),
	// --- systèmes ---
	kb(`microsoft edge`, "Microsoft", "Microsoft Edge", "Navigateur", catPoste, L{"edge"}, L{"microsoft"}, L{"Poste"}, true),
	kb(`windows server|microsoft windows|\bwindows\b`, "Microsoft", "Microsoft Windows", "Système d'exploitation", catOS, L{"windows", "windows server"}, L{"microsoft"}, L{"Poste", "Serveur", "AD / IAM"}, true),
	kb(`red hat|rhel`, "Red Hat", "Red Hat Enterprise Linux", "Système Linux", catOS, L{"red hat", "rhel"}, nil, L{"Serveur"}, false),
	kb(`ubuntu|debian|suse|almalinux|rocky linux|centos|oracle linux|amazon linux`, "", "Distribution Linux", "Système Linux", catOS, L{"ubuntu", "debian", "suse", "almalinux", "rocky", "centos"}, nil, L{"Serveur"}, false),
	kb(`noyau linux|linux kernel|\blinux\b`, "Linux", "Noyau Linux", "Système d'exploitation", catOS, L{"linux", "ubuntu", "debian", "red hat", "rhel", "centos", "suse", "almalinux", "rocky"}, nil, L{"Serveur", "Pare-feu", "Routeur", "Switch"}, true),
	kb(`apple|macos|mac os|ipados|iphone|watchos|visionos|safari|webkit`, "Apple", "Apple macOS / iOS", "Systèmes Apple", catPoste, L{"macos", "mac", "iphone", "ipad", "apple"}, nil, nil, false),
	kb(`android|pixel`, "Google", "Android", "Système mobile", catPoste, L{"android", "smartphone", "mdm"}, nil, nil, false),
	// --- protocoles & accès distant ---
	kb(`openssh|\bssh\b`, "OpenBSD", "OpenSSH", "Accès distant SSH", catProto, L{"openssh", "ssh"}, nil, L{"Serveur", "Pare-feu", "Routeur", "Switch"}, true),
	kb(`openssl|libressl|gnutls`, "OpenSSL", "OpenSSL", "Bibliothèque TLS", catProto, L{"openssl"}, nil, L{"Serveur"}, true),
	kb(`samba`, "Samba", "Samba", "Partage de fichiers SMB / AD", catProto, L{"samba", "smb", "cifs"}, nil, nil, false),
	kb(`isc bind|\bbind ?9\b|unbound|powerdns|serveur dns`, "ISC", "Serveur DNS (BIND…)", "Service DNS", catProto, L{"bind", "dns", "unbound", "powerdns"}, nil, nil, false),
	kb(`openvpn|wireguard|strongswan`, "", "VPN logiciel (OpenVPN…)", "VPN", catProto, L{"openvpn", "wireguard", "strongswan"}, nil, nil, false),
	kb(`remote desktop|\brdp\b|bureau à distance|rd gateway`, "Microsoft", "Bureau à distance (RDP)", "Accès distant", catProto, L{"rdp", "remote desktop", "bureau a distance", "rds"}, L{"microsoft"}, nil, false),
	kb(`teamviewer|anydesk|screenconnect|connectwise|splashtop|rustdesk`, "", "Outil de prise en main à distance", "Télémaintenance", catProto, L{"teamviewer", "anydesk", "screenconnect", "connectwise", "splashtop", "rustdesk"}, nil, nil, false),
	kb(`\bsudo\b|glibc|\bcurl\b|libcurl|\bxz\b|systemd|\bcups\b`, "", "Composant Linux", "Bibliothèque / service système", catProto, L{"linux", "sudo", "curl", "glibc"}, nil, L{"Serveur"}, true),
	kb(`\bsnmp\b|\bntp\b|\bldap\b`, "", "Protocole réseau (SNMP/NTP/LDAP)", "Protocole d'infrastructure", catProto, L{"snmp", "ntp", "ldap"}, nil, nil, true),
	// --- virtualisation & cloud ---
	kb(`vmware|esxi|vcenter|vsphere|vmware tools|cloud foundation|\baria\b`, "Broadcom / VMware", "VMware vSphere / ESXi", "Hyperviseur", catVirt, L{"vmware", "esxi", "vcenter", "vsphere"}, L{"broadcom"}, nil, false),
	kb(`hyper-v`, "Microsoft", "Microsoft Hyper-V", "Hyperviseur", catVirt, L{"hyper-v", "hyperv"}, L{"microsoft"}, nil, false),
	kb(`proxmox`, "Proxmox", "Proxmox VE", "Hyperviseur", catVirt, L{"proxmox"}, nil, nil, false),
	kb(`nutanix`, "Nutanix", "Nutanix", "Hyperconvergence", catVirt, L{"nutanix"}, nil, nil, false),
	kb(`citrix (virtual apps|workspace|hypervisor|xenserver|sharefile|storefront)|xenapp|xendesktop`, "Citrix", "Citrix Virtual Apps / Workspace", "Virtualisation d'applications", catVirt, L{"citrix", "xenapp", "storefront"}, nil, nil, false),
	kb(`amazon web services|\baws\b`, "Amazon", "Amazon Web Services", "Cloud public", catVirt, L{"aws", "amazon"}, nil, L{"Cloud"}, false),
	kb(`\bazure\b`, "Microsoft", "Microsoft Azure", "Cloud public", catVirt, L{"azure"}, L{"microsoft"}, L{"Cloud"}, false),
	kb(`google cloud|\bgcp\b`, "Google", "Google Cloud", "Cloud public", catVirt, L{"google cloud", "gcp"}, nil, L{"Cloud"}, false),
	// --- messagerie & collaboration ---
	kb(`exchange`, "Microsoft", "Microsoft Exchange Server", "Messagerie", catCollab, L{"exchange"}, L{"microsoft"}, nil, false),
	kb(`sharepoint`, "Microsoft", "Microsoft SharePoint", "Collaboration / GED", catCollab, L{"sharepoint"}, L{"microsoft"}, nil, false),
	kb(`microsoft 365|office 365|\bm365\b|\bteams\b`, "Microsoft", "Microsoft 365 / Teams", "Suite collaborative cloud", catCollab, L{"microsoft 365", "office 365", "m365", "teams"}, L{"microsoft"}, nil, false),
	kb(`zimbra|roundcube|\bexim\b|postfix|dovecot|sendmail`, "", "Serveur de messagerie", "Messagerie", catCollab, L{"zimbra", "roundcube", "exim", "postfix", "dovecot"}, nil, nil, false),
	kb(`confluence|jira|bitbucket|atlassian`, "Atlassian", "Atlassian Confluence / Jira", "Collaboration / tickets", catCollab, L{"confluence", "jira", "atlassian"}, nil, nil, false),
	kb(`nextcloud|owncloud`, "", "Nextcloud / ownCloud", "Partage de fichiers", catCollab, L{"nextcloud", "owncloud"}, nil, nil, false),
	kb(`\bzoom\b|\bslack\b`, "", "Visioconférence / messagerie instantanée", "Collaboration", catCollab, L{"zoom", "slack"}, nil, nil, false),
	// --- postes de travail ---
	kb(`microsoft office|outlook|\bexcel\b|powerpoint|\bvisio\b|\boffice\b`, "Microsoft", "Microsoft Office", "Suite bureautique", catPoste, L{"office", "outlook", "microsoft 365", "office 365"}, L{"microsoft"}, L{"Poste"}, true),
	kb(`google chrome|chromium|\bchrome\b`, "Google", "Google Chrome", "Navigateur", catPoste, L{"chrome", "chromium"}, nil, L{"Poste"}, true),
	kb(`firefox|thunderbird|mozilla`, "Mozilla", "Mozilla Firefox / Thunderbird", "Navigateur / messagerie", catPoste, L{"firefox", "thunderbird", "mozilla"}, nil, L{"Poste"}, true),
	kb(`adobe (acrobat|reader)|acrobat`, "Adobe", "Adobe Acrobat / Reader", "Lecteur PDF", catPoste, L{"acrobat", "adobe reader"}, L{"adobe"}, L{"Poste"}, true),
	kb(`foxit|7-?zip|winrar|notepad\+\+|vlc`, "", "Logiciel poste de travail", "Utilitaire", catPoste, L{"foxit", "7-zip", "winrar", "notepad++", "vlc"}, nil, L{"Poste"}, false),
	kb(`imprimante|printer|xerox|ricoh|kyocera|lexmark|konica|laserjet|brother`, "", "Imprimantes / multifonctions", "Impression", catPoste, L{"imprimante", "printer", "xerox", "ricoh", "kyocera", "lexmark", "konica", "canon"}, nil, nil, false),
	// --- bases de données ---
	kb(`oracle database|oracle db`, "Oracle", "Oracle Database", "SGBD", catDB, L{"oracle"}, nil, L{"Base de données"}, false),
	kb(`sql server|mssql`, "Microsoft", "Microsoft SQL Server", "SGBD", catDB, L{"sql server", "mssql"}, L{"microsoft"}, L{"Base de données"}, false),
	kb(`mysql|mariadb`, "Oracle / MariaDB", "MySQL / MariaDB", "SGBD", catDB, L{"mysql", "mariadb"}, nil, L{"Base de données"}, false),
	kb(`postgres`, "PostgreSQL", "PostgreSQL", "SGBD", catDB, L{"postgresql", "postgres"}, nil, L{"Base de données"}, false),
	kb(`mongodb|redis|elasticsearch|opensearch|cassandra|couchdb|influxdb`, "", "Base NoSQL / moteur de recherche", "SGBD", catDB, L{"mongodb", "redis", "elasticsearch", "opensearch", "cassandra", "couchdb", "influxdb"}, nil, L{"Base de données"}, false),
	// --- identité & accès ---
	kb(`active directory|kerberos|\bntlm\b|domain controller|contrôleur de domaine|netlogon|adcs|certificate services`, "Microsoft", "Microsoft Active Directory", "Annuaire / authentification", catIAM, L{"active directory", "ad / iam", "kerberos", "adcs"}, L{"microsoft"}, L{"AD / IAM"}, false),
	kb(`entra id|azure ad|azure active directory`, "Microsoft", "Microsoft Entra ID", "Identité cloud", catIAM, L{"entra", "azure ad"}, L{"microsoft"}, nil, false),
	kb(`keycloak|okta|ping identity|cyberark|beyondtrust|wallix|delinea|thycotic|duo security|rsa securid`, "", "Gestion des identités / accès à privilèges", "IAM / PAM", catIAM, L{"keycloak", "okta", "ping identity", "cyberark", "beyondtrust", "wallix", "delinea", "duo", "securid"}, nil, L{"AD / IAM"}, false),
	// --- sécurité, supervision & sauvegarde ---
	kb(`veeam`, "Veeam", "Veeam Backup & Replication", "Sauvegarde", catSecu, L{"veeam"}, nil, L{"Sauvegarde"}, false),
	kb(`commvault|acronis|veritas|netbackup|backup exec|rubrik|cohesity|nakivo|arcserve`, "", "Solution de sauvegarde", "Sauvegarde", catSecu, L{"commvault", "acronis", "veritas", "netbackup", "backup exec", "rubrik", "cohesity", "nakivo", "arcserve"}, nil, L{"Sauvegarde"}, false),
	kb(`qnap`, "QNAP", "QNAP NAS", "Stockage réseau", catSecu, L{"qnap"}, nil, nil, false),
	kb(`synology`, "Synology", "Synology NAS", "Stockage réseau", catSecu, L{"synology"}, nil, nil, false),
	kb(`netapp|ontap|powerscale|isilon|dell emc|\bunity\b|powerstore|\bhpe (3par|nimble|alletra|msa)`, "", "Baie de stockage", "Stockage", catSecu, L{"netapp", "ontap", "powerscale", "isilon", "powerstore", "nimble", "alletra", "3par"}, nil, nil, false),
	kb(`idrac|\bilo\b|integrated lights-out|\bbmc\b|supermicro`, "", "Carte d'administration serveur (iDRAC/iLO)", "Gestion hors bande", catSecu, L{"idrac", "ilo", "bmc", "supermicro"}, nil, L{"Serveur"}, false),
	kb(`bitdefender|trend micro|apex one|crowdstrike|sentinelone|symantec|broadcom endpoint|\beset\b|kaspersky|sophos|defender|withsecure|harfanglab|mcafee|trellix`, "", "Antivirus / EDR", "Protection des postes", catSecu, L{"bitdefender", "trend micro", "crowdstrike", "sentinelone", "symantec", "eset", "kaspersky", "sophos", "defender", "withsecure", "harfanglab", "trellix"}, nil, nil, false),
	kb(`splunk|wazuh|qradar|elastic siem|graylog`, "", "SIEM / journalisation", "Supervision de sécurité", catSecu, L{"splunk", "wazuh", "qradar", "graylog", "siem"}, nil, nil, false),
	kb(`zabbix|grafana|nagios|centreon|prtg|solarwinds|checkmk|veeam one`, "", "Outil de supervision", "Supervision", catSecu, L{"zabbix", "grafana", "nagios", "centreon", "prtg", "solarwinds", "checkmk"}, nil, nil, false),
	// --- développement ---
	kb(`gitlab`, "GitLab", "GitLab", "Forge logicielle / CI", catDev, L{"gitlab"}, nil, nil, false),
	kb(`github enterprise|github actions`, "GitHub", "GitHub", "Forge logicielle / CI", catDev, L{"github"}, nil, nil, false),
	kb(`jenkins|teamcity|bamboo|sonarqube|artifactory|nexus repository`, "", "Chaîne CI/CD", "Intégration continue", catDev, L{"jenkins", "teamcity", "bamboo", "sonarqube", "artifactory"}, nil, nil, false),
	kb(`\bn8n\b|node-red|zapier|make\.com`, "", "Plateforme d'automatisation", "Automatisation de flux", catDev, L{"n8n", "node-red"}, nil, nil, false),
	kb(`\bnpm\b|pypi|composer|rubygems|maven|nuget|paquet malveillant|supply chain|chaîne d'approvisionnement`, "", "Dépendances logicielles", "Chaîne d'approvisionnement logicielle", catDev, L{"npm", "pypi", "maven", "nuget"}, nil, nil, false),
	// --- applications web & métier ---
	kb(`wordpress`, "WordPress", "WordPress", "CMS", catApps, L{"wordpress"}, nil, nil, false),
	kb(`joomla`, "Joomla", "Joomla", "CMS", catApps, L{"joomla"}, nil, nil, false),
	kb(`drupal`, "Drupal", "Drupal", "CMS", catApps, L{"drupal"}, nil, nil, false),
	kb(`\bglpi\b`, "Teclib'", "GLPI", "Gestion de parc / ITSM", catApps, L{"glpi"}, nil, nil, false),
	kb(`geoserver|geonetwork`, "OSGeo", "GeoServer", "Serveur cartographique", catApps, L{"geoserver"}, nil, nil, false),
	kb(`metabase|power bi`, "", "Outil de BI / tableaux de bord", "Décisionnel", catApps, L{"metabase", "tableau", "power bi"}, nil, nil, false),
	kb(`magento|adobe commerce|prestashop|woocommerce`, "", "Plateforme e-commerce", "E-commerce", catApps, L{"magento", "prestashop", "woocommerce"}, nil, nil, false),
	kb(`moodle`, "Moodle", "Moodle", "Plateforme e-learning", catApps, L{"moodle"}, nil, nil, false),
	kb(`\bsap\b|netweaver|s/4hana`, "SAP", "SAP", "ERP", catApps, L{"sap", "netweaver", "s/4hana"}, nil, nil, false),
	kb(`odoo|\bsage\b|cegid|salesforce|servicenow|dynamics 365`, "", "Progiciel de gestion (ERP / CRM)", "ERP / CRM", catApps, L{"odoo", "sage", "cegid", "salesforce", "servicenow", "dynamics"}, nil, nil, false),
	kb(`ivanti epm|manageengine|zoho|kaseya|\bn-?able\b|landesk|sccm|configuration manager|intune`, "", "Outil de gestion de parc / RMM", "Administration des postes", catApps, L{"manageengine", "kaseya", "n-able", "sccm", "intune"}, nil, nil, false),
	// --- industriel & IoT ---
	kb(`siemens|simatic|sinec|scalance|sicam`, "Siemens", "Siemens SIMATIC / SCALANCE", "Automates / réseau industriel", catOT, L{"siemens", "simatic", "scalance"}, nil, L{"OT / industriel"}, false),
	kb(`schneider|modicon|ecostruxure`, "Schneider Electric", "Schneider Electric", "Automates / supervision", catOT, L{"schneider", "modicon", "ecostruxure"}, nil, L{"OT / industriel"}, false),
	kb(`rockwell|allen-bradley|\babb\b|moxa|phoenix contact|honeywell|mitsubishi electric|omron|wago|beckhoff|codesys`, "", "Équipement industriel", "Automates / OT", catOT, L{"rockwell", "allen-bradley", "abb", "moxa", "phoenix contact", "honeywell", "omron", "wago", "beckhoff", "codesys"}, nil, L{"OT / industriel"}, false),
	kb(`scada|\bics\b|\bautomates?\b|\bplc\b|réfrigération|refrigeration|\bcvc\b|hvac|\bgtb\b|\bbms\b|contrôleur à distance`, "", "Systèmes industriels / GTB", "Contrôle-commande", catOT, L{"scada", "automate", "plc", "gtb", "hvac", "cvc"}, nil, L{"OT / industriel"}, false),
	kb(`hikvision|dahua|axis communications|caméra|camera ip|vidéosurveillance`, "", "Vidéosurveillance / IoT", "Caméras IP", catOT, L{"hikvision", "dahua", "axis", "camera", "videosurveillance"}, nil, nil, false),
	// --- éditeurs génériques (en dernier) ---
	kb(`microsoft`, "Microsoft", "Produits Microsoft", "Logiciels Microsoft", catOS, nil, L{"microsoft"}, L{"Poste", "Serveur", "AD / IAM"}, true),
	kb(`\boracle\b`, "Oracle", "Produits Oracle", "Logiciels Oracle", catWeb, nil, L{"oracle"}, nil, false),
	kb(`\bibm\b|websphere|db2|aix`, "IBM", "Produits IBM", "Logiciels IBM", catWeb, L{"websphere", "db2", "aix"}, L{"ibm"}, nil, false),
	kb(`\bhpe\b|hewlett|\bhp\b`, "HP / HPE", "Produits HP / HPE", "Matériel / logiciels HP", catSecu, nil, L{"hpe", "hp"}, nil, false),
	kb(`\bdell\b`, "Dell", "Produits Dell", "Matériel / logiciels Dell", catSecu, nil, L{"dell"}, nil, false),
	kb(`\bgoogle\b`, "Google", "Produits Google", "Logiciels Google", catPoste, nil, L{"google"}, nil, false),
	kb(`\bapache\b`, "Apache", "Produits Apache", "Logiciels Apache", catWeb, nil, L{"apache"}, nil, false),
	kb(`\bintel\b|\bamd\b|nvidia|qualcomm|processeur|firmware|uefi|bios`, "", "Matériel / micrologiciel", "Processeurs / firmware", catOS, L{"intel", "amd", "nvidia", "uefi", "bios"}, nil, L{"Serveur", "Poste"}, true),
}

// classifyText renvoie l'entrée de la base qui correspond au texte (titre + produits), ou nil.
func classifyText(text string) *kbEntry {
	for i := range veilleKB {
		if veilleKB[i].re.MatchString(text) {
			return &veilleKB[i]
		}
	}
	return nil
}

// motsProduit : mots significatifs d'un nom de produit inconnu de la base (repli du rapprochement)
func motsProduit(s string) []string {
	stop := map[string]bool{"de": true, "des": true, "du": true, "la": true, "le": true, "les": true, "et": true, "pour": true, "and": true, "the": true, "for": true, "version": true, "versions": true, "server": true, "serveur": true, "edition": true, "enterprise": true, "community": true, "produits": true, "multiples": true, "vulnérabilités": true, "vulnérabilité": true, "dans": true}
	var out []string
	for _, w := range strings.FieldsFunc(strings.ToLower(s), func(r rune) bool {
		return !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-' || r == '.' || r > 127)
	}) {
		w = strings.Trim(w, ".-")
		if len([]rune(w)) < 3 || stop[w] || strings.IndexFunc(w, func(r rune) bool { return r >= 'a' && r <= 'z' || r > 127 }) < 0 {
			continue
		}
		out = append(out, w)
		if len(out) == 3 {
			break
		}
	}
	return out
}

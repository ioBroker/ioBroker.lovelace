![Logo](../../admin/lovelace.png)
# Funktionen

* [Benachrichtigungen](#benachrichtigungen)
* [Assist: Chat und Sprachsteuerung](#assist-chat-und-sprachsteuerung)
* [Video / Live-Stream anzeigen](#video--live-stream-anzeigen)
* [Fernseher](#fernseher)
* [Wo ein Datenpunkt verwendet wird](#wo-ein-datenpunkt-verwendet-wird)
* [Für KI-Agenten und Skripte](#für-ki-agenten-und-skripte)
* [Anmeldung und Benutzer](#anmeldung-und-benutzer)
* [ioBroker-Visu-App](#iobroker-visu-app)
* [Systemzustand im Admin](#systemzustand-im-admin)
* [Fehlersuche](#fehlersuche)

## Benachrichtigungen
Benachrichtigungen können über die `sendTo`-Funktion oder durch Schreiben in den State `lovelace.X.notifications.add` hinzugefügt werden:

```js
sendTo('lovelace.0', 'send', {message: 'Nachrichtentext', title: 'Titel'}); // vollständig
sendTo('lovelace.0', 'send', 'Nachrichtentext'); // Kurzform
```

oder

```js
setState('lovelace.0.notifications.add', '{"message": "Nachrichtentext", "title": "Titel"}'); // vollständig
setState('lovelace.0.notifications.add', 'Nachrichtentext'); // Kurzform
```

## Assist: Chat und Sprachsteuerung
Die Sprechblase oben im Dashboard (auf schmalen Bildschirmen: „Assist“ im Drei-Punkte-Menü) öffnet einen Dialog für Fragen und Befehle in normaler Sprache. Wer antwortet, bestimmst du.

### ioBroker.assistant
In den Einstellungen des Adapters als **Assistant-Instanz** eine Instanz von [ioBroker.assistant](https://github.com/ioBroker/ioBroker.assistant) auswählen. Der Dialog spricht dann mit dem Assistenten: Er kennt deine Geräte, beantwortet Fragen und schaltet.

* Jeder Benutzer des Frontends hat sein eigenes Gespräch, eine Nachfrage wie „und in der Küche?“ funktioniert also. Der Assistent sieht die Frage als von `lovelace.0:<Benutzer>` kommend.
* **Sprache:** Im ioBroker.assistant den Sprachteil einschalten (Spracherkennung, und eine Stimme, wenn Antworten vorgelesen werden sollen). Der Dialog hat dann ein Mikrofon. Die Aufnahme endet von selbst, wenn du aufhörst zu sprechen; der Assistent erkennt sie, seine Antwort wird angezeigt und, wenn er eine Stimme hat, vorgelesen. Nach einer Antwort, die eine Frage ist, hört der Dialog wieder zu.
* Browser geben das Mikrofon nur auf Seiten frei, die per `https` (oder von `localhost`) geladen wurden. Ohne hat der Dialog kein Mikrofon, egal was der Assistent kann.
* Hinter einem Reverse-Proxy muss eine gesprochene Antwort da sein, bevor der Proxy das Warten aufgibt (nginx: `proxy_read_timeout`, Standard 60 Sekunden): Der Browser fragt nach ihr, sobald du zu sprechen beginnst.

### Eigenes Skript
Ohne Assistant-Instanz wird jede Frage mit `ack=false` in den State `lovelace.X.conversation` geschrieben. Man kann ein Skript schreiben, das darauf reagiert und antwortet:

```js
on({id: 'lovelace.0.conversation', ack: false, change: 'any'}, obj => {
   console.log('Frage: ' + obj.state.val);
   if (obj.state.val.includes('Zeit')) {
      setState('lovelace.0.conversation', new Date().toString(), true); // true markiert dies als Antwort
   } else {
      setState('lovelace.0.conversation', 'Entschuldigung, das weiß ich nicht', true);
   }
});
```

## Video / Live-Stream anzeigen
Ein Video oder einen Live-Stream (z. B. Türklingel / Ring-Kamera) kann man mit einer `iframe`-Karte anzeigen, die auf die Stream-URL zeigt. Bei einer festen URL genügt eine einfache `iframe`-Karte mit `url:`. Ändert sich die URL (z. B. bei jedem neuen Clip / jeder neuen Live-Sitzung), liest man sie dynamisch aus einem State mit der [config-template-card](https://github.com/iantrich/config-template-card) (Installation über HACS).

Den ioBroker-State mit der URL (z. B. `ring.0.doorbell_625818110.Livestream.url`) als `input_text`-Entität anlegen, dann:

```yaml
type: custom:config-template-card
variables:
  URL: states['input_text.doorbell_625818110_Livestream_url'].state
entities:
  - input_text.doorbell_625818110_Livestream_url
card:
  type: iframe
  url: ${URL}
  aspect_ratio: 100%
  title: Letztes Live Video
```

(Danke an @Vippis2000 in [#575](https://github.com/ioBroker/ioBroker.lovelace/issues/575).)

## Fernseher
Ein Gerät mit Power-Status und Fernbedienungs-Status (`switch.power` + `media.key`) wird als Fernseher erkannt und
wird ein `media_player` mit `device_class: tv`: Power, Lautstärke, Mute und die Transport-Tasten funktionieren wie bei
jedem anderen Player, der Eingang des Fernsehers ist seine `source` (die Media-Karte zeigt also ein Auswahlfeld mit
HDMI 1, TV, ...) und die laufende App steht als `app_name` dran. Hat ein Fernseher keinen eigenen Play-/Pause-Status,
kommen diese Services von den Tasten seiner Fernbedienung.

Für alles Weitere hat Home Assistant keinen Media-Player-Service, deshalb werden daraus eigene Entitäten - jede mit
dem Namen des Fernsehers davor:

* die Tasten der Fernbedienung als `button`-Entitäten, z.B. `button.wohnzimmer_tv_channel_up`
* die App als `select`, z.B. `select.wohnzimmer_tv_app`, damit man eine App starten kann
* der Art-Mode eines Bilderrahmen-Fernsehers als `switch`

Eine Fernbedienung hat bis zu 32 Tasten, was die restliche Entitätenliste zuschütten würde. Die Instanz-Einstellung
**Fernbedienungstasten des TVs als Buttons** legt deshalb fest, was angelegt wird:

* *Nur Navigationstasten* (Standard): Pfeile, Select, Zurück, Exit, Home, Menü, Info, Guide und Kanal auf/ab
* *Alle Tasten des Geräts*: zusätzlich die Zifferntasten, die Farbtasten und die Transport-Tasten
* *Keine Tasten-Buttons*: gar keine

Angelegt werden nur die Tasten, die das Gerät in `common.states` seines Tasten-Status aufführt - die meisten Adapter
listen dort genau die Tasten, die das Gerät wirklich kann, mit eigenen Beschriftungen, und die werden für die Namen
verwendet.

## Wo ein Datenpunkt verwendet wird
Der Objektbrowser im Admin kann anzeigen, wo ein Datenpunkt verwendet wird (Tab "Verwendung" eines Objekts,
Markierungen im Baum und die Warnung, bevor ein Objekt gelöscht wird). Der Adapter antwortet darauf für alle
Entitäten, die er gerade bereitstellt:

* den Hauptstatus einer Entität (lesend, und schreibend, wenn eine Karte ihn schaltet)
* den Status hinter einem Attribut, z.B. `brightness` einer Lampe
* die Status, die ein Service-Call schreibt, z.B. `climate.set_temperature`

Die Stelle steht als `Entität "light.lamp"` plus `Status`, `Attribut "..."` oder `Dienst "..."`. Eine selbst
konfigurierte Entität heißt `Manuelle Entität "..."` und verweist auf die Custom-Einstellungen ihres Objekts, eine
automatisch erkannte auf die Instanz.

Zusätzlich wird jede Karte gemeldet, die die Entität anzeigt, als `Dashboard "Home"` / `Ansicht "Wohnzimmer"` /
`Karte "Lampe"` - man sieht also auch, welche Karte kaputt gehen würde. Karten in einem Stack oder einer Section
gehören zur Karte, in der sie stecken, und die Entitäten einer `custom:auto-entities`-Karte werden über deren
Filter aufgelöst.

Es antworten nur laufende Instanzen, die Instanz muss also gestartet sein.

## Für KI-Agenten und Skripte
Ein KI-Agent im ioBroker-System (ioBroker.assistant, pi-agent, ein MCP-Server) kann den Adapter fragen, was er
kann, und ein Dashboard bauen. Aus den ioBroker-Objekt-IDs allein kann er keine Karte schreiben: eine Karte
braucht die `entity_id`, die der Adapter für ein Gerät gebildet hat (`light.wohnzimmer_lampe`), und die kennt nur
der Adapter.

`help` an die Instanz liefert eine Beschreibung von allem Folgenden, geschrieben für einen Agenten:

```js
sendTo('lovelace.0', 'help', {}, answer => console.log(answer.help));
```

Die Kommandos:

| Kommando | Antwort |
| --- | --- |
| `getEntities {search?, domain?, room?, function?, id?, attributes?, limit?, offset?}` | die Entitäten mit `entity_id`, Name, Raum, Gewerk, Device-Class, Einheit und dem ioBroker-Status dahinter. `id` nimmt eine ioBroker-Status-ID und antwortet mit den Entitäten, die daraus gebaut wurden - so kommt man vom Datenpunkt zu seiner Karte |
| `getDashboards {}` | alle Dashboards mit ihren Ansichten und der Anzahl Karten |
| `getDashboardConfig {dashboard?}` | die gespeicherte Konfiguration eines Dashboards, ohne Angabe die des Haupt-Dashboards |
| `setDashboardConfig {dashboard?, config}` | speichert eine Konfiguration und zeigt sie in allen offenen Browsern. Die Antwort enthält `unknownEntities`: die `entity_id`s der Konfiguration, die der Adapter nicht bereitstellt - ein Agent, der eine erfunden hat, merkt es damit |
| `getCardTypes {}` | die in dieser Instanz installierten eigenen Karten, mit dem `custom:...`-Typ, den eine Karte benutzen muss |

`setDashboardConfig` ersetzt die komplette Konfiguration eines Dashboards. Ein Agent sollte sie also vorher mit
`getDashboardConfig` lesen und aufheben - das ist der einzige Weg zurück. Der Adapter sagt dem Agenten das in
seinem `help`-Text, aber das Dashboard ist deins: lass dir die alte Konfiguration geben, bevor ein Agent es
ändert.

### Jeder offene Browser ist ein Bildschirm
Ein Agent kann außerdem etwas auf einem offenen Browser anzeigen und dort eine Frage stellen, über browser_mod -
dasselbe, was die Status `instances.<browser>.toast` / `.popup` / `.path` machen, aber als Kommando mit Antwort:

| Kommando | Wirkung |
| --- | --- |
| `getScreens {}` | die offenen Browser mit ihrem Namen (dem ihres ioBroker-Objekts), ihrem Raum, dem was sie anzeigen können und den Ansichten, zu denen sie geschickt werden können |
| `show {screen?, room?, kind, ..., seconds?, title?}` | `text` eine Benachrichtigung, `view` wechselt zu einer Ansicht, `image` / `url` / `camera` ein Popup mit Bild, Webseite oder dem Livebild einer Kamera-Entität dieser Instanz. Ohne `screen` und `room` alle offenen Browser |
| `hide {screen?}` | schließt das Popup wieder |
| `ask {text, answers, screen?, timeoutSec?}` | eine Frage mit einem Button pro Antwort, und wartet auf den Tap: `{answer, index}` oder `{timeout: true}` |

Das sind die Kommandos `screen.getScreens`, `screen.show`, `screen.hide` und `screen.ask` aus dem gemeinsamen
Katalog der sendTo-Kommandos. ioBroker.assistant kann damit "zeig die Haustürkamera auf dem Küchen-Tablet" mit
diesem Adapter, ohne ihn zu kennen. Ein Browser ist nur ein Bildschirm, solange er offen ist.

### Einkaufs- und To-do-Listen
Die To-do-Listen der Oberfläche lassen sich mit Kommandos lesen und füllen. Damit klappt "setz Milch auf die
Einkaufsliste" auch per Sprache:

| Kommando | Was es tut |
| --- | --- |
| `getLists {}` | die Listen: `{lists: [{id, name, open, default?}]}`. Die Einkaufsliste (`todo.shoppinglist`) gibt es immer |
| `getItems {list?, done?}` | die Einträge einer Liste: `{items: [{id, text, done, due?, description?}], open, done}` |
| `addItem {list?, text, due?, description?}` | setzt einen Eintrag auf eine Liste. Ein Text, der schon offen auf der Liste steht, kommt nicht doppelt drauf |
| `updateItem {list?, id, text?, due?, description?, done?}` | ändert den Eintrag mit dieser `id` |
| `completeItem {list?, id \| text}` | hakt einen Eintrag ab; er bleibt als erledigt auf der Liste |
| `removeItem {list?, id \| text}` | nimmt einen Eintrag von der Liste; `{done: true}` alle erledigten |

Ohne `list` ist die Einkaufsliste gemeint; `list` nimmt die entity_id oder den Namen einer Liste (die Einkaufsliste
hört auch auf "Einkaufsliste" und ihren Namen in den anderen Sprachen von ioBroker). Eine Änderung erscheint sofort
in jedem offenen Browser und steht im State der Liste (`lovelace.0.control.shopping_list` für die Einkaufsliste),
bevor das Kommando antwortet. Weitere Listen sind States mit dem Entity-Typ `todo` in den Custom-Einstellungen des
Objekts.

```js
sendTo('lovelace.0', 'addItem', {text: 'Milch'}, answer => console.log(answer.item.id));
sendTo('lovelace.0', 'completeItem', {text: 'milch'});
```

Das sind die Kommandos `list.getLists`, `list.getItems`, `list.addItem`, `list.updateItem`, `list.completeItem` und
`list.removeItem` aus dem gemeinsamen Katalog der sendTo-Kommandos.

## Anmeldung und Benutzer
Mit der Einstellung „Authentifizierung“ fragt das Dashboard nach einer Anmeldung. Benutzer und Passwörter sind die Benutzer von ioBroker (Admin → Benutzer); der Adapter hat keine eigenen.

* Eine Anmeldung hält, solange sie genutzt wird: Sie endet nach 30 Tagen ohne Nutzung, beim Abmelden, oder wenn das Passwort des Benutzers geändert oder der Benutzer deaktiviert wird. Ohne „Angemeldet bleiben“ vergisst der Browser sie, wenn der Tab geschlossen wird.
* Die Einstellungen (und alles, was die Konfiguration ändert: Dashboards bearbeiten, Entities, Bereiche, Energie-Einstellungen) sind Administratoren vorbehalten. Administrator ist der Benutzer `admin` und jeder Benutzer, dem das Objekt `lovelace.<n>.configuration` gehört oder der Mitglied seiner Gruppe ist (standardmäßig die Gruppe „Administrator“). Alle anderen können die Dashboards ansehen und Geräte schalten.

### Passwort vergessen
Das Passwort ist das des ioBroker-Benutzers:

* Wer sich noch im Admin anmelden kann, setzt dort ein neues: Benutzer → Benutzer bearbeiten → neues Passwort.
* Kann sich niemand mehr im Admin anmelden, auf dem Server (Konsole oder SSH) setzen: `iobroker user passwd <Benutzer>`, z. B. `iobroker user passwd admin`. Der Befehl fragt nach dem neuen Passwort.

Ein neues Passwort beendet alle Anmeldungen dieses Benutzers in Lovelace.

## ioBroker-Visu-App
Die ioBroker-Visu-App (iOS und Android) kann Lovelace anzeigen. In den Instanzeinstellungen zeigt der Tab „App“ einen QR-Code für den Tab „Lokal“ der App; er enthält Adresse und Port dieser Instanz. In der App als Anwendung „Lovelace“ wählen; das kann der Code nicht.

Läuft eine Cloud-Instanz mit Login und Passwort von ioBroker.pro, enthält der Code auch dieses Konto samt Passwort, für den Zugriff von außen – also nicht weitergeben. Eine Cloud-Instanz, die mit ihrem APP-KEY oder mit iobroker.net arbeitet, hat kein Konto für die App und wird nicht gefragt, und mit „Authentifizierung“ und https zusammen gibt cloud das Konto nicht heraus. Über dem Code steht im Tab, welche Adressen und welches Konto darin stehen, oder warum kein Konto dabei ist.

## Systemzustand im Admin
Der Adapter meldet an die Seite „Systemzustand“ des Admin, was nur er weiß:

* ein Dashboard zeigt Entitäten, die es nicht gibt (die Karte meldet „Entität nicht gefunden“), mit den Entitäten und der Ansicht, in der sie stehen; „Öffnen“ zeigt die erste dieser Ansichten
* die für den Verlauf gewählte Instanz gibt es nicht oder sie ist deaktiviert

Eine Meldung verschwindet, sobald der Fehler behoben ist. Eine Entität ohne Wert ist keine Meldung: sie wird als „unbekannt“ angezeigt.

## Fehlersuche
Wenn der YAML-Code kaputt ist und eine leere Seite erscheint, aber das obere Menü noch da ist, kann man im Menü den Bearbeitungsmodus aktivieren (falls noch nicht aktiv) und dann über das Menü den „RAW Yaml Editor“ öffnen, in dem der vollständige YAML-Code steht und bereinigt werden kann.

Hilft das nicht, kann man das Objekt `lovelace.*.configuration` im Raw-Editor in ioBroker öffnen und dort nachsehen. Man kann dieses Objekt auch aus einem Backup wiederherstellen — es enthält die komplette Konfiguration der Visualisierung.

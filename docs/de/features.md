![Logo](../../admin/lovelace.png)
# Funktionen

* [Benachrichtigungen](#benachrichtigungen)
* [Sprachsteuerung](#sprachsteuerung)
* [Video / Live-Stream anzeigen](#video--live-stream-anzeigen)
* [Fernseher](#fernseher)
* [Wo ein Datenpunkt verwendet wird](#wo-ein-datenpunkt-verwendet-wird)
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

## Sprachsteuerung
Alle Befehle aus dem Web-Interface werden mit `ack=false` in den State `lovelace.X.conversation` geschrieben. Man kann ein Skript schreiben, das darauf reagiert und antwortet:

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

## Fehlersuche
Wenn der YAML-Code kaputt ist und eine leere Seite erscheint, aber das obere Menü noch da ist, kann man im Menü den Bearbeitungsmodus aktivieren (falls noch nicht aktiv) und dann über das Menü den „RAW Yaml Editor“ öffnen, in dem der vollständige YAML-Code steht und bereinigt werden kann.

Hilft das nicht, kann man das Objekt `lovelace.*.configuration` im Raw-Editor in ioBroker öffnen und dort nachsehen. Man kann dieses Objekt auch aus einem Backup wiederherstellen — es enthält die komplette Konfiguration der Visualisierung.

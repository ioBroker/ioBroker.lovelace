![Logo](../../admin/lovelace.png)
# Features

* [Notifications](#notifications)
* [Voice control](#voice-control)
* [Video / live streams](#video--live-streams)
* [Televisions](#televisions)
* [Where a datapoint is used](#where-a-datapoint-is-used)
* [Trouble shooting](#trouble-shooting)

## Notifications
You can add notifications via the `sendTo` functionality or by writing the state into `lovelace.X.notifications.add`:

```js
sendTo('lovelace.0', 'send', {message: 'Message text', title: 'Title'}); // full version
sendTo('lovelace.0', 'send', 'Message text'); // short version
```

or

```js
setState('lovelace.0.notifications.add', '{"message": "Message text", "title": "Title"}'); // full version
setState('lovelace.0.notifications.add', 'Message text'); // short version
```

## Voice control
All commands from the web interface are written into the `lovelace.X.conversation` state with `ack=false`. You can write a script that reacts on the request and answers:

```js
on({id: 'lovelace.0.conversation', ack: false, change: 'any'}, obj => {
   console.log('Question: ' + obj.state.val);
   if (obj.state.val.includes('time')) {
      setState('lovelace.0.conversation', new Date().toString(), true); // true marks this as the answer
   } else {
      setState('lovelace.0.conversation', 'Sorry I don\'t know, what do you want', true);
   }
});
```

## Video / live streams
You can display a video or live stream (e.g. a doorbell / Ring camera) with an `iframe` card pointed at the stream URL. For a fixed URL a plain `iframe` card with `url:` is enough. If the URL changes (a new clip / live session each time), read it dynamically from a state with the [config-template-card](https://github.com/iantrich/config-template-card) (install via HACS).

Map the ioBroker state that holds the URL (e.g. `ring.0.doorbell_625818110.Livestream.url`) to an `input_text` entity, then:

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

(Thanks to @Vippis2000 in [#575](https://github.com/ioBroker/ioBroker.lovelace/issues/575).)

## Televisions
A device with a power state and a remote-control state (`switch.power` + `media.key`) is detected as a TV and becomes
a `media_player` with `device_class: tv`: power, volume, mute and the transport buttons work as on any other player,
the input of the TV is its `source` (so the media card shows a dropdown with HDMI 1, TV, ...), and the running app is
shown as `app_name`. A TV that has no play/pause state of its own gets those services from the keys of its remote.

Home Assistant has no media-player service for everything else, so those states become entities of their own, each one
named after the TV:

* the keys of the remote as `button` entities, e.g. `button.living_room_tv_channel_up`
* the app as a `select`, e.g. `select.living_room_tv_app`, so an app can be started
* the art mode of a picture frame TV as a `switch`

A remote control has up to 32 keys, which would bury the rest of the entity list, so the instance setting
**TV remote keys as buttons** decides what is created:

* *Navigation keys only* (default): arrows, select, back, exit, home, menu, info, guide and channel up/down
* *Every key of the device*: also the digits, the colour keys and the transport keys
* *No key buttons*: none at all

Only the keys the device lists in `common.states` of its key state are created - most adapters list the subset their
device really has, with its own labels, and those labels are used for the names.

## Where a datapoint is used
The admin object browser can show where a datapoint is used (tab "Usage" of an object, markers in the tree, and the
warning before an object is deleted). The adapter answers that question for every entity it serves right now:

* the main state of an entity (read, and written when a card switches it)
* the state behind an attribute, e.g. `brightness` of a light
* the states a service call writes, e.g. `climate.set_temperature`

The place is named as `Entity "light.lamp"` plus `State`, `Attribute "..."` or `Service "..."`. An entity you
configured yourself says `Manual entity "..."` and points at the custom settings of its object, an automatically
detected one points at the instance.

On top of that, every card that shows the entity is reported, as `Dashboard "Home"` / `View "Living room"` /
`Card "Lamp"` - so you also see which card would break. Cards inside a stack or a section belong to the card they
are in, and the entities of a `custom:auto-entities` card are resolved by its filter.

Only running instances answer, so start the instance before you rely on the list.

## Trouble shooting
If you messed up the YAML code and see a blank page but still have the top menu, enable edit mode (if not already enabled) from the menu and then open the menu again to access the "RAW Yaml Editor", where you see the complete YAML code and can clean it up.

If that does not help, open the object `lovelace.*.configuration` in the raw editor in ioBroker and have a look there. You can also restore that object from a backup — it contains the complete configuration of your visualization.

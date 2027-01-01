# Migrating themes (2026 frontend update)

Home Assistant rewrote its theme engine in 2026. **Existing themes keep
working** – the old variables are still supported. But some adapter versions
bring changes you can see. This guide lists them by adapter version:

| You update … | Read |
|--------------|------|
| from 5.x or older | [Version 6.0.0](#version-600-frontend-20260527) and [Version 8.0.0](#version-800-frontend-20261125) |
| from 6.x or 7.x | [Version 8.0.0](#version-800-frontend-20261125) |

## Contents

* [Version 6.0.0 (frontend 20260527)](#version-600-frontend-20260527): new theme engine, white input fields
* [Version 8.0.0 (frontend 20261125)](#version-800-frontend-20261125): `primary-color` reaches the controls, square pictures, blue covers
* [FAQ](#faq)

---

## Version 6.0.0 (frontend 20260527)

The rewritten theme engine arrived with this version. The most common visible
problem: **white input-field backgrounds**.

### The problem: white input fields

Several input elements (text fields, selects, sliders, switches, checkboxes, time
inputs …) now use new components. They **no longer** take their background from
the old `--mdc-text-field-fill-color` / `--input-fill-color` variables, but from a
**new variable**:

```
--ha-color-form-background
```

Its default values are:

| Mode | Default | Result |
|------|---------|--------|
| Light | `--ha-color-neutral-95` | ≈ `#f3f3f3` (near-white) |
| Dark | `--ha-color-neutral-20` | ≈ `#363636` (dark) |

**Important:** the dark value only applies **when dark mode is active**.
`--ha-color-form-background` does **not** follow `--card-background-color`. So if
your theme only sets `card-background-color` and the old `--mdc-text-field-*`
variables (like the classic *synthwave* theme), `--ha-color-form-background` stays
at the light default → **white fields**, even in an otherwise dark theme.

---

### Quick fix

Set the new `--ha-color-form-background` variable (plus the hover and disabled
variants):

```yaml
my_theme:
  ha-color-form-background: 'var(--card-background-color)'          # field background
  ha-color-form-background-hover: 'var(--light-primary-color)'      # on hover
  ha-color-form-background-disabled: 'var(--primary-background-color)'  # disabled
```

You can also use fixed colors instead of `var(...)`, e.g.
`ha-color-form-background: '#34294f'`.

#### Related: white accordions / expansion panels

The same kind of new token affects expanded **accordions / expansion panels**
(e.g. in the Browser Mod settings panel). Their header background uses
`--ha-color-fill-neutral-normal-active`, which also defaults light. If you see
white accordion headers, add:

```yaml
my_theme:
  ha-color-fill-neutral-normal-active: 'var(--card-background-color)'
  ha-color-fill-neutral-normal-hover: 'var(--light-primary-color)'
```

In general, the rule is the same for all of these: legacy-only themes don't
override the new `--ha-color-*` tokens unless dark mode is active (see below).

> For the *synthwave* theme, adding exactly these three lines is enough – it
> already sets `card-background-color`, just not `ha-color-form-background`. The
> current upstream version of the theme sets this variable itself.

---

### Recommended theme template (light + dark)

So that light and dark both look right, use the `modes` block. Home Assistant
then picks the matching set automatically:

```yaml
my_theme:
  # shared
  primary-color: "#18bcf2"
  accent-color: "#f36d00"
  modes:
    light:
      primary-background-color: "#fafafa"
      card-background-color: "#ffffff"
      secondary-background-color: "#e5e5e5"
      primary-text-color: "#212121"
      secondary-text-color: "#727272"
    dark:
      primary-background-color: "#111111"
      card-background-color: "#1c1c1c"
      secondary-background-color: "#282828"
      primary-text-color: "#e1e1e1"
      secondary-text-color: "#9b9b9b"
      ha-color-form-background: "#1c1c1c"
      ha-color-form-background-hover: "#282828"
      ha-color-form-background-disabled: "#111111"
```

Setting `--ha-color-form-background` per mode is exactly what colors the new input
fields correctly. In light mode you usually don't need it (the light default is
fine); in dark mode (or for dark themes without `modes`) it is required.

---

### What changed?

#### 1. New layered color-token system

There are now three layers of color variables:

| Layer | Examples | Purpose |
|-------|----------|---------|
| **Core** | `--ha-color-primary-50`, `--ha-color-neutral-90` … | Raw palette. Not meant to be used directly. |
| **Semantic** | `--ha-color-text-primary`, `--ha-color-fill-neutral-normal-resting`, `--ha-color-surface-*` | Purpose-based colors, derived from core. |
| **Legacy (compat)** | `--card-background-color`, `--primary-text-color`, `--primary-color` … | Still present and still work. |

Themes that set the old variables keep working. But new components partly read
the semantic or `--wa-*` variables – which a legacy-only theme does not override.

#### 2. `primary-color` and the new palette

The new components take their color from the `--ha-color-primary-*` palette. In
this version the frontend generates that palette only for the default theme (the
color pickers in the user profile). The `primary-color` of a custom theme does
not reach it, so switches, buttons and checkboxes stay in the default blue –
that changed with [version 8.0.0](#version-800-frontend-20261125).
**Backgrounds/surfaces are never derived** – set them yourself.

#### 3. Dark mode

Dark mode applies the dark values of the new color layers **only when dark mode
is actually active**. A "dark-looking" theme applied in light mode (without
`modes`) starts from the **light** default colors → white fields. So use the
`modes` block.

#### 4. Removed internal files

Internally, old style files were removed and replaced by a new theme system.
Themes that only use documented HA variables are unaffected. Themes that copied
internal variable names may break.

---

## Version 8.0.0 (frontend 20261125)

**Nothing breaks and no theme variable was removed.**

### What changed?

Three defaults change visibly; each one can be adjusted with a single line in
your theme:

1. The `primary-color` of a custom theme now also colors switches, buttons and
   checkboxes (before: default blue).
2. Pictures and avatars are rounded squares instead of circles.
3. Open covers are blue instead of purple.

#### 1. `primary-color` now reaches switches, buttons and checkboxes

Until now the `primary-color` of a custom theme did not reach the new
components: switches, buttons, checkboxes, radio buttons, tabs and progress bars
stayed in the default blue. Now the frontend generates the
`--ha-color-primary-*` palette and `light-primary-color`, `dark-primary-color`
and `darker-primary-color` from your theme's `primary-color`, so these controls
follow your theme.

The rules:

* It only happens if the theme sets `primary-color` as a real color (`"#18bcf2"`,
  `rgb(…)`, a color name). Values like `var(--something)` and transparent colors
  are skipped.
* Everything your theme sets itself wins, e.g. your own `light-primary-color`.
* A very dark or very light `primary-color` is brightened or darkened for the
  generated palette, so the controls stay visible. `primary-color` itself is not
  changed.
* `state-icon-color` and `text-primary-color` are **not** derived, so entity
  icons keep their color.

What to do:

* **You like the new look:** nothing.
* **Your theme used `primary-color` mainly as a (dark) header color:** set the
  header on its own and use `primary-color` for the color the controls should
  have:

  ```yaml
  my_theme:
    primary-color: "#ff7edb"                  # switches, buttons, checkboxes …
    app-header-background-color: "#241b2f"    # the header
  ```

* **You want the previous look (default blue controls):** set one key of the
  palette yourself. Then the frontend generates nothing:

  ```yaml
  my_theme:
    ha-color-primary-50: "#18bcf2"
  ```

The color pickers in the user profile (primary and accent color) now also work
with custom themes, for each color the theme does not set itself.

#### 2. Pictures and avatars are rounded squares

Pictures of persons, users and entities (`entity_picture`), e.g. in tile cards,
badges and on the map, are now rounded squares instead of circles. To get the
circles back:

```yaml
my_theme:
  ha-picture-border-radius: "50%"
```

#### 3. Open covers are blue instead of purple

The default of `state-cover-active-color` changed from purple to blue. To get the
purple back:

```yaml
my_theme:
  state-cover-active-color: "var(--purple-color)"
```

---

## FAQ

**Do I have to rewrite my theme completely?**
No. In most cases adding `ha-color-form-background` (plus `-hover` and
`-disabled`) is enough.

**My theme was dark-only and now looks partly light (white fields).**
That's the most common case. Set `ha-color-form-background` to a dark color (e.g.
`var(--card-background-color)`). Optionally move the values into a `modes: dark:`
block and enable dark mode, so the dark defaults of the new variables apply
automatically.

**Where do I configure the theme?**
As before, in the adapter settings under "Themes" (YAML). The adapter passes these
themes unchanged to the frontend.

**Do I need the new `--ha-color-*` variables?**
For most themes, adding **`ha-color-form-background`** is enough – it's the one new
variable that affects almost everyone (white input fields). The other
`--ha-color-*` variables are only needed for fine-tuning.

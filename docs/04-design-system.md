# 04. Design system

## Identity

Kept from the existing site: the navy and coral mark, the green search band, white rounded panels on a grey page. Changed: green text and buttons are darker (white on the old green was 3.3:1; it is now 5.0:1), spacing and type follow one scale, decoration is limited to the coral corner in the opening panel, taken from the logo.

## Tokens

Defined once in `frontend/src/styles/index.css`, used through Tailwind names.

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#EEF1F5` | `#081222` | Page |
| `surface` | `#FFFFFF` | `#101E33` | Panels, inputs |
| `sunken` | `#F5F7FA` | `#0B182B` | Table heads, quiet areas |
| `ink` / `muted` | `#061F42` / `#4B5B70` | `#E8EEF6` / `#A8B6C8` | Text |
| `line` / `control` | `#D9DFE7` / `#7A889A` | `#2A3C56` / `#768AA6` | Dividers / input borders (3:1) |
| `brand` | `#15803D` | `#54D682` | Main action, focus ring |
| `navy`, `coral` | `#061F42`, `#FF5A45` | `#04152E`, `#FF5A45` | Identity |
| `danger`, `warn` | `#B42318`, `#8A4B00` | `#FF978B`, `#FFC86B` | Problems, cautions |

- **Type:** headings in Red Hat Display (one self-hosted variable file, 29 KB, `font-display: optional` so nothing jumps). Text in the system font.
- **Corners:** 8 px controls, 12 px panels, full for the search field and badges. **Shadow:** only on things that float.
- **Spacing:** Tailwind's 4 px steps. Page width 80 rem, reading width 68 characters.
- **Icons:** Lucide, 16, 20 or 24 px. Icon-only buttons always have a name.
- **Breakpoints:** 390, 640, 768, 1024, 1280 px.

## Components

In `components/ui`: button and link button (primary, secondary, ghost, danger; loading and disabled states), field, password field, select, checkbox, quantity, badge, alert, table, pages, accordion, dialog and sheet, confirmation, skeleton, empty and error states, stars, price, stock badge, breadcrumbs. In `components/product`, `order` and `layout`: card, gallery, search box with suggestions, timeline, header, bottom bar, footer.

## Behaviour

| Principle | In this shop |
|---|---|
| Show what is happening | Buttons show progress and cannot be pressed twice; the cart count changes at once; payment says "being confirmed" until it is |
| Prevent errors | Quantity stops at what is available; destructive actions ask first and name the item |
| Easy to undo | Removing a cart line offers "Undo" |
| Recognise, not recall | Recently viewed, saved addresses, filters visible and in the address bar |
| Help people recover | Errors sit next to the field, and focus moves to the first one |

## Phones

- Bottom bar: Home, Categories, Search, Wishlist, Cart. Account is in the header. The bar is not used in the admin area.
- Filters and sorting open in a sheet. Dialogs use the native `<dialog>`: focus stays inside, Escape closes, focus returns to the button that opened it.
- On a product page a purchase bar appears only while the main button is off screen, and gives way to the footer.
- Space is reserved for the bar and the phone's safe area (`--bottom-nav`), so nothing is hidden behind it.
- Inputs use the right keyboard (`inputmode`, `autocomplete`) and 16 px text, so iPhones do not zoom in.

## Accessibility rules

Text contrast 4.5:1, controls 3:1. Targets 44 px where practical, never under 24. Visible focus everywhere. One `h1` per page. Movement stops when the visitor asks for reduced motion. Nothing depends on hover or colour alone.

## Words

Sentence case, short, specific. A button says what will happen ("Place order") and the result uses the same word ("Order placed"). Never "Payment done" before the bank says so.

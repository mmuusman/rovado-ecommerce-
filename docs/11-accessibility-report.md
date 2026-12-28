# 11. Accessibility report

**Target:** WCAG 2.2 AA. **Status:** automated checks and keyboard tests pass. **No person using a screen reader has tested it,** so conformance is not claimed.

## Before and after

| | Live site | Now |
|---|---|---|
| Buttons without a name on the product page | 8 | 0 |
| Main landmark, skip link | None | Yes |
| White on green | 3.3:1 | 5.0:1 |
| Page titles | One for all | One each |

## Checked automatically

| Check | Coverage | Result |
|---|---|---|
| axe, WCAG A and AA plus best practice, light theme | Public pages, filled cart and checkout, account, admin, on desktop and phone | Nothing to fix |
| axe contrast, dark theme | The same pages | Nothing to fix |
| No sideways scrolling | 320, 360, 375, 390, 430, 480, 600, 768, 820, 1024, 1280, 1440, 1920 px | Pass. 320 px equals 400% zoom on a 1280 px screen |
| Text at double size, without zoom | The same pages at 390 and 1280 px | Pass: nothing cut off in a control, no sideways scrolling |
| High-contrast mode, emulated in Chrome | Home, category, product, cart, checkout, sign-in | Pass: every control has an outline, focus is visible |
| Targets at least 24 × 24 px | Main shop pages on a phone | Pass |
| Bottom bar covers nothing | The same | Pass |
| Keyboard only | A test uses the shop without a mouse, starting at the skip link | Pass |
| Escape closes, focus returns | Filter sheet, dialogs | Pass |
| Errors are tied to fields and get focus | Checkout, sign-in | Pass |
| Reduced motion | Home page | Pass |

After each page change, focus moves to the content and the new title is announced.

axe finds only part of all possible problems.

## Found and fixed on the way

- Closing a dialog with its button lost the keyboard position. In Safari, closing it any way did: Safari focuses the page area around a pressed button, not the button.
- On phones, the cart and wishlist links had a name that did not match the visible word once they held something.
- The demonstration notice was outside any landmark.
- Wide tables could not be scrolled by keyboard, and pushed the page sideways on phones.
- The phone's bottom bar covered one pixel of the footer.
- With text at double size, the header, cart and staff lists were wider than a phone.
- In high-contrast mode, main buttons and the chosen menu item looked like plain text.

## Still to do by hand

1. NVDA with Chrome, VoiceOver on an iPhone: search, product, cart, checkout, order page.
2. Windows' own contrast themes, by eye.
3. Voice control on the checkout.

The accessibility page on the site says how to report a problem, once a support address is set.

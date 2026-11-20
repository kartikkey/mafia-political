# NETAGIRI: Calmer Pace and Phone-Friendly Play

NETAGIRI will run at a noticeably calmer pace. Walking, eliminations, sabotage, meetings and bots all slow down by about 25–35%.
The whole game will also be playable on a phone, held upright or sideways. Phones get an on-screen joystick and a much less cluttered screen.

## Who it's for
- **Players who found matches too frantic.** They get more time to think, talk and vote.
- **Players joining from a phone,** for example friends who open the invite link on WhatsApp.

## Core features and experience

### 1. Calmer pace (all devices)
| What | Now | New |
|---|---|---|
| Walking speed | 160 | 120 (25% slower) |
| Elimination cooldown | 25 s | 35 s |
| First elimination after match start | 12 s | 18 s |
| Sabotage cooldown | 30 s | 45 s |
| Power cut length | 15 s | 18 s |
| Document leak length | 20 s | 25 s |
| Emergency meeting cooldown | 60 s | 75 s |
| Role reveal screen | 4 s | 6 s |
| "Meeting called" transition | 2 s | 3 s |
| Discussion | 40 s | 55 s |
| Voting | 20 s | 30 s |
| Vote results screen | 4 s | 6 s |

**Bots slow down as well:**
- They pause longer between tasks: 3–7 s instead of 1.5–4 s.
- Each task takes them longer: 7–12 s instead of 5–9 s.
- Bot agents try to eliminate about half as often.
- Bots wait longer before voting: 5–20 s instead of 2.5–12 s.

These numbers are easy to tweak later.

### 2. Phone layout (screens narrower than a tablet)
- **Joystick:** a thumb-stick in the bottom-left corner moves the character. Keyboard controls still work on desktop.
- **Action buttons in the bottom-right:**
  - The buttons show only the actions available right now: Use / Task, Report, Eliminate, Sabotage, Emergency meeting.
  - Each is a large round button, at least 56 px.
- **Less clutter:**
  - The players list, task list and map overlay collapse into small icon buttons along the top. Tapping one opens it as a sheet over the map; tapping again or swiping it away closes it.
  - The news ticker becomes a single slim line.
  - Cooldown timers show on the action buttons themselves, not as separate panels.
- **Mini-games** open full screen on phones, with larger drag targets and buttons.
- **Meeting screen:**
  - Vote cards sit in a 2-column grid when the phone is upright, and 3–4 columns when it's sideways.
  - Chat is a drawer that slides up from the bottom, with an unread count.
  - The replay minimap shrinks to fit the screen.
- **Join, Lobby and Results** stack into one column. Every button is easy to tap.
- **Both orientations:**
  - Upright: the map fills the screen, the joystick and action buttons sit at the bottom, and the icons sit at the top.
  - Sideways: the joystick and buttons sit at the left and right edges, so the map gets more room.
- **Fewer accidental gestures:** the page won't zoom or scroll while you play. The joystick and buttons won't trigger text selection or pull-to-refresh.

## User flow
1. A friend opens the invite link on a phone, picks a name and an avatar, and joins the lobby. The lobby fits the screen with no sideways scrolling.
2. The match starts. The role reveal stays up a little longer.
3. The player walks with the joystick. When they're near a station, "Use" appears in the bottom-right, and tapping it opens the mini-game full screen.
4. A body is reported. Everyone has 55 s to discuss in the chat drawer and 30 s to vote with the large vote cards.
5. Results show in one column, with Play again and the invite link easy to reach.

## UI/UX feel
- The same 16-bit Parliament look, with the same fonts and colours.
- Phone controls are semi-transparent pixel-style buttons, so they don't hide the map.
- Sheets and the chat drawer slide in quickly. Buttons give a small press animation.

## Implementation phases
- **Phase 1 (MVP, built now):**
  - The calmer pace values and slower bots.
  - The phone layout for every screen (Join, Lobby, Game, Mini-games, Meeting, Results), upright and sideways.
  - The joystick, the action buttons that change with what's possible, and the collapsible top panels.
- **Phase 2:**
  - Match speed presets the host picks in the lobby: Relaxed, Normal, Fast.
  - Light vibration on phones for eliminations, sabotage alerts and meeting calls.
- **Phase 3:**
  - Settings to move the joystick to the left or right side and change its size.
  - An "add to home screen" app-style install, with full-screen play.

## Assumptions
- "Noticeably calmer" means the values in the table above. They apply to every match. There is no speed setting in Phase 1.
- Walking slows for everyone, ghosts included. Bots still follow the same rules as human players.
- The phone layout applies to screens narrower than a typical tablet. Tablets and desktops keep the current layout.
- The keyboard still works on desktop. The joystick appears only on touch screens.
- No game rules change, only timing and layout.
- The new timings reach the live site only after the next deploy.

[README.md](https://github.com/user-attachments/files/36495562/README.md)
# Mos' Bacon Enlistment 0.6.0

A Chrome extension for DLSU enlistment. Everything is on one page: list your classes, pick sections (with teachers, times and seats), see your week on a calendar, and press **Fill now**. Overlapping classes are not allowed. It never submits for you. You click **Final Submit** in Archer’s Hub yourself.

## Install
1. Open `chrome://extensions` and turn on **Developer mode**.
2. Remove any older version (Archer’s Enlistment), then click **Load unpacked** and choose this folder.
3. Click the toolbar icon → **Open Mos' Bacon Enlistment**.

## Use it (top to bottom)
1. **Your classes**: type each course code, e.g. `ACCBUS3`. Put the most important class on top, since it is filled first.
2. **Pick sections**: click **Open Course Finder**, choose your campus and term there, come back and click **Refresh from Course Finder**. Every section shows its teacher, times and seats.
   - **+ Add** puts a section on your calendar. Clicking another section adds it as a backup, and **Use this** swaps it onto the calendar.
   - A section that overlaps a class on your calendar says **Overlaps …** and can’t be added.
3. **Weekly schedule**: your chosen sections, Monday to Saturday.
4. **Fill now**: open Course Selection in Archer’s Hub, then press it. Green = picked. Red = do that one yourself in the portal. Then Final Submit.

**Add more classes later** (bottom) is a separate list with its own fill button. It never changes Your classes.

## No overlaps
- The planner won’t add a section that overlaps another class’s chosen section.
- If you type an overlap by hand, both rows turn red, the calendar shows them in red, and Fill now refuses to run until you fix it.
- While filling, if your first choice is full and a backup would overlap a class already picked, that backup is skipped.
- Overlaps can only be checked for sections whose times were loaded with Refresh.

## Fill messages
- **Picked**: done in the portal (not submitted).
- **All your sections are full or closed**: pick another section in the portal.
- **Section … is not offered**: the code doesn’t match a section in the portal.
- **Not on your Course Selection page**: not offered to you, already taken, or a prerequisite is missing.
- **Skipped: … overlaps**: every section you listed would clash with a class already picked.

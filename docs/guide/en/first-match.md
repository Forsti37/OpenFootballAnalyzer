# Your first match

## 1. Set up team and squad

![The start screen with library and projects](../images/en/start.png)

1. On the left under **Own teams**, add your team with **+**. The short name appears later in the
   score. For youth teams you also set the length of a half here.
2. Add the opponent under **Opponents**.
3. Click your team and add a season, for example `2026/27`.
4. Click the season, open **Squad** and enter the players, or use **Import CSV…**. The file has one line per player:

   ```
   Number;First name;Last name;Position
   7;John;Smith;W
   ```

## 2. Create a match

In the season, choose **New match**, then opponent, date and Home or Away, and click
**Create & open**. OFA creates a separate project for it: a folder ending in `.ofa`. It is normally
in `Documents\OpenFootballAnalyzer`. You can change the location in the settings.

It also works without the library: type a name on the right and click **Create**. But then there is
no squad to assign players from.

## 3. Load a video

![The window for importing a video](../images/en/import.png)

Click **Import video…** at the bottom right and drag the file into the window, or use
**Choose file…**. MP4 with H.264 and AAC works best.

- **Copy into project** on: the video is in the project folder. You can take the folder to another
  PC.
- Off: you save space, but the file has to stay where it is.

**YouTube:** You play public and unlisted videos via their link. With **Download local copy**, single
frames and aligning work too. Only download videos you have the rights to.

For Drive see [Google Drive](google-drive.md), for broadcasts see [Live](live.md).

## 4. Set the kick-off

Go to the kick-off and press **M**, then **Enter**. From now on OFA shows match clock and score.

![The milestone menu](../images/en/milestones.png)

With **M** you also set half-time, goals, cards and substitutions. **Enter** always takes the next
section that is still missing. For a goal, OFA asks for the team and, for your own team, the scorer. **Page up** and
**Page down** jump from milestone to milestone.

## 5. Tagging

Every category in the tag panel has a key, for example **T** for Cross. One press tags the situation,
with a few seconds before and after. The video keeps running.

![After tagging: the quick-assign window waits for number and rating](../images/en/quick-assign.png)

Right afterwards you have 2.5 seconds for details:

| Input              | Effect                                    |
| ------------------ | ----------------------------------------- |
| `7`                | Player with shirt number 7                |
| `7`, `Space`, `10` | several players                           |
| `F5`, `F6`, `F7`   | good ▲, neutral ●, bad ▼                  |
| `Esc`              | done; a number already typed still counts |

You set the time under **Settings → Quick-assign window**.

- **Pressing, Build-up and Counter** have a start and an end: press once to start, press again to stop. Here `1` picks your own team and `2` the opponent; add players later.
- **Wrong tag?** `Ctrl+Z` undoes it, `Ctrl+Backspace` deletes the last tag.
- **Add details later:** click the tag in the list and enter players, labels or a note in the
  inspector on the right.
- **Connect situations:** `Ctrl+L` links the tag to the previous one, for example Regain "leads to"
  Chance.
- **More room:** `F11` shows only the video, the tag panel and a small timeline.

You create your own categories and keys with the pencil next to **Tag panel**.

## 6. Evaluate

The button next to the search opens the filters: half, category, rating, player, labels and pitch
zones. You can save filters you use often.

![The tag list with the filters open](../images/en/filter.png)

Under **Stats**, OFA counts, for example, categories per player. A click on a number shows exactly
those tags, the triangle next to it plays them one after the other.

![The stats: players in the rows, categories in the columns](../images/en/stats.png)

[Back to the overview](README.md)

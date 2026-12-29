# Seeya · U of T Campus Map

**[Open campus map ↗](https://seeyamap.com/)** · Enter a room code like `UC 266` to find the entrance and floor.

Seeya is an unofficial student map of the University of Toronto’s St. George, Scarborough and Mississauga campuses.

<a href="https://seeyamap.com/"><img src="docs/cover.svg" width="620" alt="Yabbi looks for UC 266 on the campus map"></a>

[Try a fictional route →](https://peachmo16.github.io/PeachMo16/try/seeya/index.html?lang=en#demo)

Leave the tram stop at **09:54** for a 10:00 class in Room 204. The west lift gets you there at **09:59**. If it’s out, you arrive at **10:02** via the east entrance, or **10:04** if you only find out at the lift.

To try your own floor plan, choose **Use your own map → Route editor**.

**Offline** · Download [try/index.html](try/index.html) with **Download raw file**. Open it in a browser and add `?lang=en` to the file URL for English.

<details>
<summary>When should I leave if the west lift is out?</summary>

Select **West lift** and compare **Before leaving** with **At the closure**. The second option counts the walk to the lift and the return to the fork. All times and outages are simulated.

[![The west entrance takes 5 minutes. The east entrance takes 8 minutes.](docs/preview.svg)](docs/route.html)

| Step-free route | Walk | Lift | Time | Leave by for 10:00 |
| --- | ---: | ---: | ---: | ---: |
| West door | 202 m | 75 s | 277 s → 5 min | 09:55 |
| East door from the start | 375 m | 75 s | 450 s → 8 min | 09:52 |
| East door after backtracking | 475 m | 75 s | 550 s → 10 min | 09:50 |

Close both lifts and the planner reports no step-free route. The [planner](try/planner.mjs) uses [Dijkstra’s algorithm](lib/indoor.mjs) to find the quickest remaining path. It assumes 1 m/s on foot, 75 seconds per lift and 20 seconds per staircase. It rounds up once to the next whole minute. [Planner tests](try/test.mjs) check both detours.

</details>

<details>
<summary>Draw a route on your own floor plan</summary>

In **Use your own map**, choose **Route editor**. To start with a saved map, download [two-ways.json](docs/two-ways.json) and choose **Open JSON** in the editor. The lift route takes **110 seconds**. Switch off **Step-free only** and the quickest route takes **45 seconds** via the stairs.

1. Choose **+ Floor plan** for a PNG, JPEG or WebP, or start on the grid. Set **Plan width** in metres. For multiple floors, place the plans side by side in one image and connect their landings.
2. Mark the path along corridors. Each point connects to the previous one. Choose **End path**, then select a point to start a branch. Crossing lines connect only at shared points. Use **Move** to reposition a point. With the drawing focused, arrow keys move the cursor, Shift moves farther and Enter places a point.
3. Select a line or use **Edit a link**. New links default to level. Mark ramps, lifts, stairs, closures and unverified segments. Enter a measured length or clear it to use the drawing scale.
4. Choose **Start** and **End**. **Step-free only** excludes stairs and unverified links. Closed links are always excluded. Results depend on your marks. Verify gradients, door widths and lift access on site.
5. Choose **Save JSON** to keep a copy before refreshing or closing the tab. The saved file includes your image unless you uncheck **Include the image in JSON**. Replacing the image preserves relative point positions.
6. Choose **Use this map** to try your route with the current class time. **Export plan** saves a copy with the map and notes. Export walk records separately.
7. Open **Walk timer** on your own route. After timing a walk, check **I walked this route in person** to include it. Compare the estimate with completed walks and optionally move your departure earlier. Practice and simulated closures stay out of these statistics. Walks stay in this browser.

Each drawing supports 300 points and 800 bidirectional links. Images can be up to 6 MiB and 24 megapixels with an aspect ratio from 1:10 to 10:1.

</details>

<details>
<summary>Replay the original route demo</summary>

[Open the original demo ↗](https://peachmo16.github.io/PeachMo16/#route) or download [route.html](docs/route.html) with **Download raw file**. Open it in a browser to replay the walk in English or Chinese. Choose **Route editor** or append `#editor` to the local file URL to open the editor directly.

- Turn on **West lift out of service** and set departure to 09:52. You arrive at the bell.
- Close both lifts. The route disappears while **Avoid stairs** is on. Switch it off to see the stairs.
- Choose **Next day**. The class stays on its original date until you choose **Move to today**.

[Route tests](tests/route.test.mjs) check the path, timing and date changes.

</details>

<details>
<summary>Run the routing engine · source, tests and offline build</summary>

From the repository root, use Node.js 18 or later. No packages are required. This runs [the editor’s routing engine](lib/indoor.mjs) on the [sample graph](docs/two-ways.json).

```sh
node --input-type=module <<'JS'
import { readFileSync } from 'node:fs';
import { readMap, findPath } from './lib/indoor.mjs';

const map = readMap(readFileSync('docs/two-ways.json', 'utf8'));
console.log(findPath(map, { stepFree: true }).seconds);  // 110
console.log(findPath(map, { stepFree: false }).seconds); // 45
JS
```

- `blankMap()` creates an empty `seeya.indoor.v1` drawing. Points have positive integer IDs, labels and coordinates from 0 to 1 relative to the top left. Width is in metres. Aspect ratio is width divided by height.
- Links have endpoints `from` and `to`, a `kind` of `level`, `ramp`, `lift`, `stairs` or `unknown`, a Boolean `closed` and a measured length in `metres` or `null`. Lift and stair lengths default to zero. The same walking speed and lift and stair times apply as in the demo.
- `readMap()` validates an object or JSON string and throws on malformed graph data. The editor decodes any image before replacing the current drawing.
- `findPath(map, { from, to, stepFree })` defaults to the saved selections. Missing or disconnected endpoints return `null`. Each leg includes the link index, kind, direction, distance and time. See the [engine tests](tests/indoor.test.mjs).

Refresh the embedded engine and Yabbi artwork in [route.html](docs/route.html), regenerate the route comparison and rebuild the [offline planner](try/README.md).

```sh
node scripts/embed.mjs
node scripts/preview.mjs
node try/build.mjs
node scripts/embed.mjs --check
node scripts/preview.mjs --check
node try/build.mjs --check
node --test tests/*.test.mjs try/test.mjs
```

</details>

<details>
<summary>中文 · 查教室、试走虚构路线，或用自己的平面图画路线</summary>

[打开多大校园地图 ↗](https://seeyamap.com/) · 输入课表上的教室号，例如 `UC 266`，查看从哪个门进、上几楼。这是学生制作的非官方地图，覆盖多伦多大学三个校区。

[试走虚构校园 →](https://peachmo16.github.io/PeachMo16/try/seeya/index.html?lang=zh#demo) · 10:00 上课，09:54 下电车，走西门、乘电梯，09:59 到二楼 204。西梯停运时，选「出发前知道」会改走东门，10:02 到。选「走到才知道」要再折返，10:04 到。想准时到，前一种情况最晚 09:52 出发，后一种要提前到 09:50。停运和用时均为模拟。

1. 在「用自己的地图」里点「路线编辑器」。也可以用 GitHub 的 **Download raw file** 下载 [try/index.html](try/index.html)，在浏览器里离线打开。
2. 用「打开 JSON」导入[双路线示例](docs/two-ways.json)，走电梯用时 110 秒。取消「只走无台阶路线」，路线会改走 45 秒的楼梯。
3. 画自己的路线时，导入底图并填写整张图的实际宽度。沿走廊点选，点「结束连线」后再选已有点画分支。交叉的线只有共用点位才相通。
4. 点路段可标注坡道、电梯、楼梯、未核实或封闭状态，也可填写实测长度。多层图纸可并排放在一张图上，用楼梯或电梯连接。选择起终点后查看蓝线和分段用时。结果取决于标注，坡度、门宽和电梯状态需现场核实。
5. 刷新或关闭网页前点「保存 JSON」。默认会把原图一起保存，取消勾选可只导出路网。点「用这张图」就能按原来的上课时间试走。计划和实地试走记录可分别导出。
6. 用自己的地图打开「试走计时」。结束时勾选实走，就能比较实际和预计用时，必要时提前出发。虚构校园和模拟封路只记为练习。记录留在本机。

[原版演示](https://peachmo16.github.io/PeachMo16/#route)也可下载 [route.html](docs/route.html) 离线打开，点右上角「中文」。

</details>

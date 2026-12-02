# The web editor

YAML on the left, the diagram on the right, updated as you type.

## Writing

- **Autocomplete** (<kbd>Ctrl</kbd>+<kbd>Space</kbd>) suggests keys, built-in types and allowed values, from the same schema as the [reference](/reference/dsl). Hovering a key shows what it does.
- **Problems** are underlined in the YAML and listed below it with their [code](/reference/diagnostics). Click one to jump to it. While there are errors the last good diagram stays visible, marked as stale.
- **Help** opens a quick reference.

## Fine-tuning in the preview

- **Drag** a resource to move it. That writes `at:` into the YAML, pinning it; dropping it inside another group also changes its `in:`. Hold <kbd>Alt</kbd> to keep it in its current group.
- Drag a **group** by its label (or anywhere once it's selected). A selected group has a corner handle for resizing.
- **Link** two things by dragging the round arrow handle of a selected resource or group onto another one, or by <kbd>Shift</kbd>+dragging from one to the other. That adds `a -> b` to `links:`. The target lights up green, or red if it can't be linked (to itself, or a link that already exists).
- **Reroute** a link by clicking it, then dragging its line: each drag adds a *joint*, a [`via`](/reference/dsl) waypoint the route must pass through. Drag a joint to move it, double-click it to remove it, or click **Reset route** to hand the link back to the router. Orthogonal routes still go around boxes between joints; `route: straight` links run straight from joint to joint.
- **Guides** help you write positions by hand. The compass in the top left shows which way `x` and `y` run on screen (they turn with `settings.view.rotation`), and its thick arrow shows the auto-layout flow (`settings.layout.direction`). Point at the floor to see the cell under the pointer, and its `at:` inside the group it falls in, since `at` is relative to the parent group. The highlighted cell and the `0, 0` mark on the floor show where you are. **Axes** and **Coords** next to the zoom buttons turn them on and off.
- **Click** to select; the YAML scrolls to match, and selecting in the YAML selects in the preview. The arrow keys nudge the selection by one cell.
- **Unpin** hands the selection back to automatic layout. **Pin all** pins everything where it is.
- <kbd>Ctrl</kbd>+<kbd>Z</kbd> undoes from either side. Every change from the preview is a small edit to your text, so your comments and formatting stay put.
- Drag or scroll to pan; <kbd>Ctrl</kbd>+wheel or the zoom buttons to zoom, **Fit** to see it all.

## Icons, themes and examples

- **Icons** opens a searchable picker for the bundled packs, the packs your diagram declares, and packs you add (**Add zip…**, **Add folder…**, including vendor downloads). Click an icon to set it on the selected resource, or drag it onto a resource in the preview. See [Icons](/guide/icons).
- The **theme** picker sets `settings.theme`. See [Themes](/guide/themes).
- **Examples** opens a gallery of example diagrams.

## Files, sharing and export

- Your work **autosaves** in the browser. **New**, **Open** and **Save** work with `.yaml` files on your computer.
- **Export SVG** and **Export PNG** download the diagram. Exported SVGs carry the label font (Inter) with them, so labels look the same wherever the file is opened.
- **Share** copies a link that opens the diagram. The YAML is compressed into the part of the link after `#`, which browsers never send to a server, so nothing is uploaded. Very large diagrams make long links that some apps cut off; the editor warns you.

## Offline

The editor is an installable app: use your browser's **Install** option. After the first visit it works offline, including layout and the bundled icon packs. When a new version is available it tells you, and updates when you click **Reload**.

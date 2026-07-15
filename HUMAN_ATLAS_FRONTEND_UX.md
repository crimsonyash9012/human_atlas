# Human Atlas — Frontend UX Specification

**Version:** 1.0  
**Status:** Product-design baseline  
**Scope:** Responsive web application, desktop-optimized graph workspace  
**Design intent:** Unity Visual Scripting’s explicit graph grammar + Notion’s calm information architecture + Figma’s spatial fluency and selection-driven properties

---

## 1. Experience thesis

Human Atlas should feel like a serious thinking instrument, not a mental-health chatbot and not a decorative mind map.

The interface has three jobs:

1. make a complicated story legible;
2. make every AI interpretation inspectable and reversible; and
3. keep a growing personal graph navigable over months or years.

The product borrows interaction principles, not visual imitation:

- **From Unity Visual Scripting:** nodes have explicit types, ports, and relationships; structure is visible rather than hidden in prose.
- **From Notion:** information appears in calm blocks, sidebars collapse, commands are searchable, and progressive disclosure prevents overload. Notion’s documented slash-command and keyboard-first model is the relevant precedent, not its page aesthetic.
- **From Figma:** the canvas is spatial and fluid; selection drives a right-side properties panel; navigation, zoom-to-selection, direct manipulation, version history, and keyboard fluency are first-class. Figma’s current interface explicitly centers a canvas between navigation and properties panels.

Human Atlas must remain more constrained than all three. Users are working with sensitive, uncertain interpretations of their lives. Visual polish cannot turn hypotheses into apparent facts.

### Desired emotional character

- Calm, exact, private, and quietly intelligent.
- Curious without being intrusive.
- Dense when the user asks for depth, sparse by default.
- Serious without looking clinical.
- Warm enough for personal reflection, but never anthropomorphic.

### Explicitly rejected character

- Glowing “AI brain” imagery.
- Therapy-chat bubbles.
- Neon cyberpunk graph lines.
- Gamified streaks, badges, or emotional urgency.
- A canvas full of animated particles.
- Node colors that resemble diagnostic severity.
- A cheerful assistant avatar watching the user.

---

## 2. Application shell

```text
┌──────────────────────────────────────────────────────────────────────────────────┐
│ Atlas title / breadcrumb      Search / command     View · Share · History · More │
├──────────────────┬────────────────────────────────────────────┬───────────────────┤
│ ATLAS LIBRARY    │                                            │ INSPECTOR         │
│                  │               GRAPH CANVAS                 │                   │
│ Recent           │                                            │ Overview          │
│ Saved            │       [Event] ──supports──▶ [Belief?]      │ Evidence          │
│ References       │           │                 proposed       │ Alternatives      │
│ Open questions   │           ▼                                │ Connections       │
│                  │       [Emotion]                            │ History           │
│ Sources          │                                            │                   │
│ Views            │                                            │ Actions           │
├──────────────────┴────────────────────────────────────────────┴───────────────────┤
│ Scope: Selected node + evidence    Ask or type a graph command…          Send  ↑ │
└──────────────────────────────────────────────────────────────────────────────────┘
```

### 2.1 Top bar

Left to right:

- Back/forward navigation.
- Atlas breadcrumb: workspace → atlas → current view/focus.
- Editable atlas title.
- Save/sync state: “Saved,” “Saving…,” “Offline,” or conflict state; never a decorative cloud icon alone.
- Search/command trigger.
- Current view selector: Overview, Focus, Timeline, Outline.
- Share/export.
- History.
- More menu: duplicate, archive, delete, settings, report.

The top bar remains visually quiet. The primary action is exploring the graph, not creating another artifact.

### 2.2 Left sidebar: Atlas Library

The left sidebar is a collapsible navigation tree with these sections:

- **Recent atlases** — last opened/updated.
- **Saved views** — named live views and immutable snapshots.
- **Saved references** — bookmarks to nodes, edges, evidence, questions, concepts, or external resources.
- **Open questions** — unresolved question nodes across the current atlas.
- **Sources** — story revisions and appended reflections.
- **Views** — Overview, Focus, Timeline, Outline, and user-saved filters.
- **Archived** — hidden by default.

Sections remember collapsed state. Users can reorder saved items, but semantic graph hierarchy is not represented as a file tree.

Sidebar width:

- Default 248 px.
- Resizable from 208–360 px.
- Collapsed to 48 px icon rail.
- `⌘/Ctrl + \` toggles the left sidebar.

### 2.3 Center: semantic canvas

The center canvas is the primary workspace. It is infinite in navigation but bounded in displayed semantic density. The canvas background should feel like paper at distance: subtle neutral field with an optional low-contrast dot grid that fades at high zoom.

### 2.4 Right sidebar: Inspector

The Inspector opens when a semantic object is selected. With nothing selected, it shows atlas-level information: summary, sources, open questions, review queue, and display controls.

Default width 336 px; resizable to 480 px. It can collapse to an icon rail. Selecting an object temporarily reopens it when collapsed, following Figma’s useful selection-properties pattern.

### 2.5 Bottom command bar

The command bar is a scoped graph-command surface, not a chat dock. It contains:

- Scope chips.
- Text field.
- Suggested graph operations based on selection.
- Submit/cancel.
- Processing and result state.

It can expand into a 360–520 px review drawer only when a question produces a graph patch.

---

## 3. Information hierarchy

Human Atlas uses four information levels:

1. **Atlas:** durable map spanning sources and sessions.
2. **View:** one projection of the atlas: overview, focus, timeline, outline, or saved view.
3. **Semantic object:** node, edge, relationship, question, evidence span, or concept mapping.
4. **Interpretation state:** source, extracted observation, AI hypothesis, user-confirmed, contested, or rejected.

Users should always know:

- Which atlas am I in?
- Which view and graph version am I seeing?
- What is selected?
- Was this stated, inferred, or confirmed?
- What evidence supports it?
- What would happen if I accept/edit/reject this?

---

## 4. Graph visual grammar

### 4.1 Node anatomy

```text
┌─ icon  Event ───────────────────────────── stated ─┐
│ Manager criticized the presentation               │
│ 14 Mar 2026 · Work                                 │
│                                                    │
│ 2 evidence   4 connections                         │
└────● related context                     outcome ●─┘
```

Every visible node may show:

- Type icon and type name.
- Concise label, maximum three lines.
- Epistemic badge: Stated, Extracted, Hypothesis, Confirmed, Contested.
- Optional time/context line.
- Evidence/connection counts at medium or high zoom.
- Typed connection ports only when selected, hovered, or in connect mode.

### 4.2 Node shapes

Shape reinforces type but should not create a board-game vocabulary users must memorize.

| Family | Shape treatment | Included types |
|---|---|---|
| Source/context | Folded-corner card | Source, concept |
| Lived occurrence | Soft rectangle | Event, experience |
| Subjective state | Rounded capsule-card | Emotion, belief, need/value |
| Action/future | Chamfered card | Behavior, goal, strategy |
| Inquiry | Bracketed card | Question |
| Higher-order inference | Double-border card | Pattern |
| Person | Compact portraitless card | Person |

Avoid human profile photos by default. Third-party images increase privacy and emotional bias.

### 4.3 Epistemic styling

Epistemic state takes priority over psychological type.

| State | Treatment |
|---|---|
| User stated | Solid neutral border; “Stated” text badge |
| AI extracted | Solid border with small extraction glyph |
| AI hypothesis | Dashed or segmented border; “Hypothesis” badge |
| User confirmed | Solid accent edge plus check badge |
| User edited | Solid accent edge plus edit badge |
| Contested | Split accent treatment plus “Contested” badge |
| Rejected | Hidden from normal view; strikethrough only in history/review |
| Archived | Reduced contrast; absent from default view |

State cannot be communicated with color alone.

### 4.4 Type colors

Use restrained family accents rather than a rainbow:

- Events/experiences: blue-gray.
- Emotions: muted coral.
- Beliefs/interpretations: violet-gray.
- Needs/values/goals: muted amber/green.
- People/relationships: teal-gray.
- Questions: indigo.
- Sources/evidence: neutral slate.

No color means “good,” “bad,” “healthy,” or “dangerous.”

### 4.5 Edge grammar

Edges are typed assertions, not unlabeled lines.

- Arrowhead only for directed edges.
- Label appears on selection, hover, or sufficient zoom.
- Solid line: accepted/user-stated relationship.
- Dashed line: proposed/inferred relationship.
- Double thin line or inline conflict marker: contradiction/complication.
- Low-confidence lines have lower visual prominence, not lower accessibility contrast when selected.
- Edge width reflects display priority/evidence support only; never probability of cause.

Crossing edges are routed behind nodes and receive a subtle bridge/gap. At low zoom, edges collapse into cluster-level bundles.

### 4.6 Ports

Unity contributes the useful idea of ports, but Human Atlas ports should appear only on interaction:

- Left/right: contextual or relational connections.
- Top: evidence/support.
- Bottom: consequence, answer, or contained detail.

Port labels use semantic actions such as “supports,” “involves,” or “precedes,” not technical input/output jargon. Dropping a connection opens a relationship picker; it does not commit an arbitrary unlabeled edge.

### 4.7 Level of detail

| Zoom level | Display |
|---|---|
| Far | Named clusters, key people/events, open-question count |
| Medium | Node labels, types, epistemic badges, primary edges |
| Near | Evidence counts, time/context, ports, edge labels |
| Inspect | Inspector and evidence; node itself does not become a mini-document |

The canvas must never attempt to show an entire 10,000-node atlas at readable detail.

---

## 5. Core graph interactions

### 5.1 Pan and zoom

- Trackpad two-finger pan; pinch zoom.
- Mouse wheel pans vertically by default; `Shift` + wheel pans horizontally.
- `⌘/Ctrl` + wheel zooms.
- Hold `Space` to temporarily enter hand/pan mode.
- Zoom centers on cursor or pinch midpoint.
- Minimap appears only for graphs larger than one viewport and can be disabled.
- Zoom percentage/control sits bottom-right.

### 5.2 Select

- Click selects one node or edge.
- `Shift` + click adds/removes from selection.
- Drag empty canvas creates a marquee selection when Move tool is active.
- Click empty canvas clears selection.
- `Esc` moves outward through states: editing → menu → patch review → selection → focus view.
- Selection is mirrored in Outline view for accessibility.

### 5.3 Navigate connections

With a node selected:

- `Tab` moves through outgoing/primary connections.
- `Shift + Tab` moves through incoming/secondary connections.
- Arrow keys choose the nearest node directionally.
- `Enter` opens the Inspector and places keyboard focus in its overview.
- `Shift + 2` zooms to selection.

### 5.4 Open and focus

- Double-click a node enters Focus view with its one-hop neighborhood.
- Single-click selects without zooming.
- `F` focuses selected objects.
- Breadcrumb adds the focus path, allowing return to prior focus.
- Focus does not create or duplicate graph objects.

### 5.5 Expand

Expansion is the signature interaction.

Entry points:

- `E` on a selected node.
- “Expand” node action.
- Drag from the node’s expansion handle into empty canvas.
- Ask a scoped question in the command bar.

Expansion menu choices depend on node type:

- Show evidence.
- Add explicit detail.
- Explore possible causes.
- Explore timeline.
- Look for recurrence.
- Find exceptions.
- Explore needs/values.
- Explore goal blockers.

After selection:

1. The target gains a quiet active ring.
2. A small progress chip appears beside it: “Finding evidence,” “Checking alternatives,” “Validating.”
3. Existing graph stays interactive.
4. Proposed nodes arrive as a bounded translucent branch.
5. A review tray opens with additions grouped into Observations, Interpretations, Alternatives, Contradictions, and Questions.
6. Accept/edit/reject decisions update the overlay immediately.
7. Commit applies the accepted subset as one version.

No automatic recursive expansion.

### 5.6 Collapse and reveal

- Collapse hides a branch without deleting it.
- A collapsed node shows a count badge by type and review state.
- `Option/Alt` + click collapse toggles all children within the current focused projection.
- Reveal actions include “Show one level,” “Show accepted only,” and “Show all in this branch.”

### 5.7 Move and layout

- Dragging changes view coordinates only.
- A short drag threshold prevents accidental movement during selection.
- Alignment guides appear for nearby nodes.
- Pinned nodes display a subtle pin only when selected.
- Auto-layout offers: Balanced, Timeline, Flow, Radial, Compact.
- Auto-layout previews before applying and preserves pins.
- “Tidy selection” affects only selected view coordinates.

Moving a node never changes psychological meaning or edge semantics.

### 5.8 Create manually

Manual creation is intentionally secondary:

- Press `N` or double-click empty canvas.
- Choose node type from a compact palette.
- Type label, then optionally add evidence/context in Inspector.
- Manual nodes are marked “You added.”

Dragging from a port to empty canvas can create a node and relationship in one flow. Relationship type must be selected before commit.

### 5.9 Connect

- Select source node and press `C`, or drag from a visible port.
- Hover candidate target to preview allowed relationship types.
- Drop opens a searchable relationship menu ranked by semantic compatibility.
- Relationships with causal meaning display a caution and require evidence/intent confirmation.
- Duplicate edges are prevented or routed to edit existing edge.

### 5.10 Merge and split

**Merge:** Multi-select compatible nodes → Merge. Preview shows surviving label, evidence union, duplicate edges, conflicts, history, and affected saved references. User chooses values before commit.

**Split:** Select node → Split. A structured dialog lets the user define two or more claims, assign evidence, and assign connections. Nothing is guessed silently.

### 5.11 Delete, reject, and archive

These must remain distinct:

- **Reject interpretation:** tells the AI the proposed meaning is not accepted; remains as a scoped negative constraint/history.
- **Archive object:** removes accepted/user-created content from normal view without declaring it wrong.
- **Delete user-created object:** creates a reversible version; source revisions remain governed separately.
- **Delete source:** warns which nodes and memory lose evidence.

The primary key is never “Delete” for an AI hypothesis; it is “Reject.”

---

## 6. Views

### 6.1 Overview

Curated high-level clusters and central objects. Intended for orientation and return visits. Default after initial graph creation.

### 6.2 Focus

Selected node(s) plus a bounded neighborhood. Best for expansion and evidence review. Breadcrumb preserves path.

### 6.3 Timeline

Horizontal or vertical time axis with lanes such as Work, Family, Relationship, and Self. Unknown/relative times appear in a separate “Time uncertain” lane. Temporal confidence is visible.

### 6.4 Outline

Fully keyboard- and screen-reader-operable list/table representation. Supports selection, evidence, review, edit, merge, archive, and expansion. It is a first-class view, not an accessibility fallback.

### 6.5 Review view

Temporary overlay that shows one patch as a change set:

- Added objects in green-neutral accent.
- Edited objects with before/after.
- Rejected/deferred operations in gray.
- Dependency markers.
- Evidence and alternatives beside high-impact hypotheses.

Reviewing one operation can invalidate dependents; the UI explains this before changing them.

---

## 7. Inspector

### 7.1 Inspector header

- Type icon and type.
- Editable label.
- Epistemic/review badge.
- Confidence phrase.
- More menu.
- Primary action row based on state: Accept, Edit, Reject, Expand, Restore.

### 7.2 Inspector sections

The Inspector is one scrollable panel with sticky section tabs:

#### Overview

- Full proposition/description.
- Subject/person attribution.
- Time and context.
- Ontology concepts with “educational lens” treatment.
- User notes.
- Status and sensitivity.

#### Evidence

- Strongest support first.
- Contradicting and qualifying evidence in separate groups.
- Each excerpt shows source title, revision/date, location, and directness.
- Click jumps to a split source viewer with highlight.
- “Why this evidence?” reveals a concise rationale, not chain-of-thought.
- Evidence independence groups prevent duplicate retellings looking like multiple proof points.

#### Alternatives

- Primary and alternative hypotheses shown as peer cards.
- Relative language: “more supported,” “also plausible,” “under-supported,” or “cannot distinguish.”
- Supporting/counterevidence per alternative.
- Discriminating question.
- User can accept multiple compatible alternatives or leave unresolved.

#### Contradictions

- Shows whether conflict is logical, temporal change, context difference, perspective difference, ambiguity, user correction, or entity conflict.
- Offers: Preserve both, Qualify scope, Split by time, Split by context, Clarify.

#### Connections

- Grouped by relationship type and direction.
- Search/filter within connections.
- Hover highlights edge and counterpart node on canvas.

#### History

- Object-level chronological versions.
- Actor: You, AI proposal, system migration, collaborator.
- Before/after semantic diff.
- “Restore as new version,” never destructive rewind.

### 7.3 Confidence UX

Do not show 87% in the primary interface. Show:

- Directly stated.
- Strong support.
- Moderate support.
- Tentative.
- Contested.
- Unknown.

Hover/click reveals component explanation: directness, evidence coverage, attribution, time/entity clarity, alternatives, contradiction, inference depth.

### 7.4 Empty Inspector

When nothing is selected:

- Atlas summary.
- Sources.
- Current graph version.
- Open questions.
- Proposed items awaiting review.
- Display controls and legend.

---

## 8. Chat / graph command experience

### 8.1 Principle

The text surface is a natural-language command line for the graph. It must not look or behave like a companion chat.

Avoid:

- left/right message bubbles;
- assistant avatar/name;
- typing dots;
- “How are you feeling today?” opener;
- a transcript that becomes primary content;
- free-form answers not represented in the graph.

### 8.2 Command bar states

**Idle:** Placeholder changes with selection: “Ask about this belief…” or “Ask across this atlas…”

**Scoped:** Scope chips appear before the field:

- Selected node.
- Selected nodes.
- Current focus.
- This atlas.
- Selected atlases.

Clicking a chip explains exactly what will be used. Cross-atlas scope is never inferred silently.

**Composing:** Suggested operations appear above the bar:

- Why might this happen?
- When did this begin?
- What contradicts this?
- Is this true in other contexts?
- Show evidence.

**Processing:** Show truthful workflow stages, elapsed time, Cancel, and “You can continue exploring.” No simulated thinking text.

**Result:** Canvas patch overlay + review drawer. The command line shows a short orientation and links to new objects. It does not show a long answer bubble.

### 8.3 Command history

An optional compact activity drawer records:

- User command.
- Scope used.
- Question node.
- Patch/version produced.
- Status.

This is operational history, not AI memory. Clicking an item selects the resulting subgraph.

### 8.4 Corrections in natural language

“That wasn’t fear; it was anger” should:

1. detect selected/referenced target;
2. preview reject/supersede and new user-confirmed emotion;
3. show dependent hypotheses that will be invalidated;
4. request one commit confirmation; and
5. create graph history and correction constraint.

---

## 9. Saved references

### 9.1 What can be saved

- Node.
- Edge.
- Evidence passage.
- Question.
- Alternative hypothesis.
- Timeline moment.
- Saved graph view.
- External research reference, inert until explicitly ingested.

### 9.2 Save interaction

- `S` saves current selection as a reference.
- Bookmark icon appears in Inspector header.
- Optional label/note popover; saving itself is one click.
- Destination defaults to private Saved References.

### 9.3 References library

The left sidebar opens a searchable drawer with:

- All.
- Nodes.
- Evidence.
- Questions.
- Views.
- External.

Each card shows atlas, object type, label, saved date, current status, and whether the target changed since saving.

### 9.4 Reference integrity

- Live references follow current authorized state and show change badges.
- Snapshot references preserve graph version.
- If target is archived, user can still open history.
- If target/source is deleted, the reference becomes an explanatory tombstone—not a broken silent link.
- Cross-atlas references are explicit connections, not ambient memory.

---

## 10. History and versioning

### 10.1 History panel

Opens from top bar or `⌘/Ctrl + Shift + H` as a left/center overlay, not replacing the Inspector.

Contains:

- Branch selector.
- Version timeline grouped by date/session.
- Actor and change type.
- Source/AI/user/collaborator badges.
- Named versions and automatic checkpoints.
- Filter: semantic edits, AI review, layout only, source changes, merges, restores.

### 10.2 Version preview

Click a version to enter read-only Preview mode:

- Top bar clearly says “Viewing version 42.”
- Canvas uses that version’s semantic state and saved layout if available.
- Current-version additions fade behind only when Compare is enabled.
- No editing is allowed until returning to current or duplicating/branching.

### 10.3 Compare

Compare any two versions:

- Added nodes/edges.
- Removed/archived.
- Changed labels/claims/status/confidence/evidence.
- Merges/splits.
- Source additions.
- View-only changes hidden by default.

Selection in diff highlights the affected canvas object and Inspector before/after.

### 10.4 Restore

“Restore this version” means create a new compensating version matching the old semantic state. Confirmation summarizes how many objects change and which newer sources remain unaffected or require choice.

### 10.5 Future collaboration history

- Branch creation/merge visible.
- Collaborator identity and comment links.
- Merge conflict preview at object/field level.
- No silent last-writer-wins for semantic claims.

---

## 11. Keyboard shortcuts

Use `⌘` on macOS and `Ctrl` on Windows/Linux unless specified. Every shortcut appears in menus and the searchable shortcut panel opened with `?`.

### Global

| Shortcut | Action |
|---|---|
| `⌘/Ctrl + K` | Command palette / search |
| `⌘/Ctrl + P` | Jump to atlas, source, node, or saved reference |
| `⌘/Ctrl + N` | New atlas/story |
| `⌘/Ctrl + Z` | Undo as a new local/semantic action where valid |
| `⌘/Ctrl + Shift + Z` | Redo |
| `⌘/Ctrl + \` | Toggle left sidebar |
| `⌘/Ctrl + .` | Toggle Inspector |
| `⌘/Ctrl + Shift + H` | History |
| `⌘/Ctrl + Shift + L` | Toggle light/dark/system cycle |
| `?` | Shortcut panel |

### Canvas navigation

| Shortcut | Action |
|---|---|
| Hold `Space` | Temporary hand tool |
| `V` | Move/select tool |
| `H` | Persistent hand tool |
| `+` / `-` | Zoom in/out |
| `Shift + 1` | Zoom to fit current view |
| `Shift + 2` | Zoom to selection |
| `0` | Zoom to 100% |
| Arrow keys | Select nearest node directionally; pan if none selected |
| `Tab` / `Shift + Tab` | Traverse related nodes/connections |
| `F` | Focus selection |
| `Esc` | Exit edit/menu/review/selection/focus progressively |

### Selection and editing

| Shortcut | Action |
|---|---|
| `Enter` | Open/edit selected object |
| `N` | New node |
| `C` | Connect selected node |
| `E` | Expand selected node |
| `S` | Save reference |
| `⌘/Ctrl + D` | Duplicate user-created node/view; never duplicate an AI claim silently |
| `⌘/Ctrl + A` | Select visible objects; second press selects full current projection with warning |
| `Shift + click` | Add/remove selection |
| `Delete/Backspace` | Contextual reject/archive/delete confirmation |
| `⌘/Ctrl + Enter` | Commit current patch review |
| `⌘/Ctrl + /` | Selection action menu |

### Views and graph commands

| Shortcut | Action |
|---|---|
| `1` | Overview |
| `2` | Focus |
| `3` | Timeline |
| `4` | Outline |
| `/` | Focus graph command bar when not editing text |
| `⌘/Ctrl + Enter` | Submit command when command bar is focused |
| `⌘/Ctrl + Shift + E` | Show evidence for selection |
| `⌘/Ctrl + Shift + C` | Find contradictions |

Shortcuts do not fire while typing unless they include command/control. Users can remap single-key canvas shortcuts later; MVP provides keyboard-layout awareness and a visible setting.

---

## 12. Context menus

Context menus are selection-aware, searchable when large, and grouped by intent.

### 12.1 Node context menu

```text
Open in focus                         F
Expand…                              E  ›
Show evidence                ⌘⇧E
Find contradictions           ⌘⇧C
──────────────────────────────────────
Edit                                 Enter
Connect…                             C
Save reference                       S
Add note
──────────────────────────────────────
Change type…                         ›
Merge with…                          ›
Split…
──────────────────────────────────────
Accept / Reject / Restore     contextual
Archive
Delete…                       user-created only
──────────────────────────────────────
Copy link
Show history
Report
```

Expansion submenu contains only valid operations for that node type.

### 12.2 Edge context menu

- Inspect relationship.
- Show evidence.
- Find alternatives.
- Edit type/label.
- Reverse direction only when ontology allows.
- Save reference.
- Accept/reject/archive.
- History/report.

### 12.3 Empty-canvas context menu

- New node.
- Paste.
- Ask about this region/selection.
- Tidy view.
- Auto-layout.
- Fit view.
- View settings.

### 12.4 Multi-selection menu

- Focus selection.
- Save as view.
- Ask about selection.
- Compare.
- Merge compatible nodes.
- Align/distribute view positions.
- Archive.

Destructive or semantic actions stay below a divider and display consequences.

---

## 13. Command palette

`⌘/Ctrl + K` opens a Notion-like searchable action surface with Figma-like object awareness.

Result groups:

- Actions for current selection.
- Navigate to atlas/node/source/reference.
- Switch view.
- Ask/expand operations.
- History versions.
- Settings and help.

Each result shows shortcut, scope, and whether it changes semantic state. Recent actions appear only after the user has used the product; avoid a noisy blank-state list.

Slash `/` focuses the graph command bar, not the global palette. `⌘/Ctrl + /` opens the selection action menu.

---

## 14. Animation and motion

Motion explains change; it does not perform intelligence.

### 14.1 Motion principles

- Preserve spatial continuity.
- Animate only objects affected by the action.
- Keep common interactions under 200 ms.
- Do not continuously pulse AI nodes.
- Never animate emotional intensity.
- Respect `prefers-reduced-motion` and offer an in-product reduced-motion setting.

### 14.2 Motion specifications

| Interaction | Motion | Duration |
|---|---|---:|
| Node select | Border/accent transition, no scale bounce | 100–140 ms |
| Inspector open | Fade + 8 px slide from right | 160–200 ms |
| Sidebar toggle | Width/opacity transition | 180–220 ms |
| Focus view | Smooth camera pan/zoom | 280–360 ms |
| Collapse branch | Children fade and travel 8–16 px toward parent | 180–240 ms |
| Expand proposal | Edge draws then nodes fade/settle outward | 260–420 ms total |
| Accept proposal | Proposed treatment resolves to committed styling | 180–240 ms |
| Reject proposal | Fade to review tray/history, not explosive removal | 160–220 ms |
| Auto-layout | Interpolated positions with pinned nodes fixed | 300–500 ms |
| Version compare | Crossfade plus changed-object emphasis | 220–300 ms |

Use an ease-out curve for entrances and standard ease-in-out for spatial relocation. Spring motion, if used at all, has near-zero overshoot.

### 14.3 Processing animation

Use a small staged progress chip and static skeleton placeholders. Do not show generative particles traveling through the graph, a fake neural network, or token streaming as “thought.”

### 14.4 Reduced motion

- Camera jumps with a short crossfade.
- Node positions update without travel.
- Edges appear immediately.
- No parallax, pulsing, or animated grid.
- Focus is never moved unexpectedly.

---

## 15. Dark mode

Dark mode is a complete semantic theme, not color inversion.

### 15.1 Surfaces

Suggested hierarchy:

- Canvas: deep neutral blue-gray, not pure black.
- Panels: slightly lighter neutral.
- Cards: one elevation above canvas.
- Popovers: highest neutral surface with defined border.
- Text primary: warm off-white.
- Text secondary: cool gray with WCAG-compliant contrast.

Pure black exaggerates edge glow and creates eye fatigue in dense graphs. Pure white text blooms. Use restrained contrast.

### 15.2 Edge and node contrast

- Unselected edges remain visible but quiet.
- Selected connection paths increase both opacity and width.
- Proposed dashed borders must remain legible at 100% zoom.
- Evidence and epistemic badges use text/icon/border, not hue alone.
- Focus rings remain distinct from selection and confidence styling.

### 15.3 Theme behavior

- Options: Light, Dark, System.
- Theme updates instantly without canvas re-layout.
- Saved coordinates and screenshots are theme-independent.
- Shared/exported artifacts use an explicit export theme.
- `⌘/Ctrl + Shift + L` cycles theme.

### 15.4 High contrast

Offer a separate high-contrast mode. It is not equivalent to dark mode. Increase borders, text contrast, focus visibility, and edge-label backgrounds while reducing reliance on subtle surface differences.

---

## 16. Search and navigation

### Global search

Search across authorized:

- Atlases.
- Nodes/edges.
- Source text.
- Questions.
- Saved references.
- Concepts.

Result shows type, atlas, matching excerpt, epistemic state, time, and whether the result is archived. Search never surfaces another graph through ambient memory without authorization.

### In-view find

`⌘/Ctrl + F` searches only the current projection and highlights matching objects without hiding context. Filters can narrow node type, review state, stated/inferred, source, time, and sensitivity.

### Breadcrumbs and back/forward

Back/forward preserves selection, focus path, viewport, and Inspector tab. Navigating to a source/evidence span should return to exactly the prior graph state.

---

## 17. Empty, loading, error, and safety states

### Empty atlas

Show one primary action: “Add a story.” Include a fictional miniature graph preview and two sentences explaining that AI suggestions remain reviewable hypotheses.

### Sparse result

Show the supported small graph without apologizing. Suggest one or two context questions. Never pad with generic psychology.

### Loading

Preserve submitted story and display truthful stages. Existing atlas content remains usable.

### Model/service failure

State:

- whether the story was saved;
- what failed in safe language;
- whether retry is safe;
- what remains usable; and
- support code.

Do not say the AI was “confused” or “thinking too hard.”

### Offline/reconnect

Existing cached view can remain readable where policy permits. Semantic edits queue only if conflict semantics are supported; otherwise preserve local draft intent and explain that reconnection is required to commit.

### Safety interruption

Use a calm inline panel anchored above the command bar or source result:

- Direct acknowledgement.
- Immediate next action/resources from verified policy.
- Clear statement that Human Atlas is not monitoring or emergency care.
- Preserve the user's story/draft.
- Suppress decorative graph expansion that would trivialize risk.

Safety UI is never a red flashing modal unless a platform security event—not psychological content—requires it.

---

## 18. Accessibility

- Meet WCAG 2.2 AA for all core flows.
- Outline view provides complete semantic parity.
- Canvas objects have accessible names including type, label, epistemic state, confidence, evidence count, and connection count.
- Keyboard users can pan, select, traverse, expand, inspect, review, connect, merge, split, save, and open history.
- Visible focus is distinct from selection.
- Screen-reader announcements summarize patch arrival and review changes without reading every node automatically.
- Do not encode meaning with color, position, shape, or motion alone.
- Support 200% browser zoom and resizable sidebars.
- Touch targets at least 44 × 44 CSS px in touch layouts.
- Reduced motion and high contrast are independent preferences.
- Complex graph gestures always have menu/button equivalents.

---

## 19. Responsive behavior

### Desktop ≥ 1280 px

Three-pane shell plus command bar. Full graph editing.

### Compact desktop/tablet 768–1279 px

- Left sidebar overlays or collapses.
- Inspector is a right drawer.
- Canvas remains primary.
- One side panel open at a time by default.

### Mobile < 768 px

Mobile browser is optimized for capture, review, focus, outline, evidence, and simple expansion—not large-canvas editing.

- Default view is Outline/Focus.
- Canvas is available as a simplified neighborhood view.
- Inspector becomes a bottom sheet.
- Command bar stays above keyboard.
- Merge/split, mass layout, and complex manual connection may redirect to desktop with preserved intent.

Do not squeeze the full desktop canvas between two tiny panels.

---

## 20. Future collaboration UX

- Live collaborator cursors are optional and off by default for private reflection.
- Presence shows initials only when a graph is explicitly shared.
- Comments attach to objects without changing semantic state.
- Suggested edits appear as patch reviews.
- Branching is presented as “Create a private working version,” not Git terminology for ordinary users.
- Merge preview shows semantic object/field conflicts and evidence changes.
- User can share a bounded view rather than the entire atlas.
- Collaborators never gain source access merely because a derived node was shared.

---

## 21. Design-system requirements

### Typography

- UI sans serif optimized for dense labels and international text.
- 14–16 px primary UI text.
- Node labels 13–15 px depending on zoom.
- Monospace reserved for IDs/debug/admin—not user concepts.
- Avoid all-caps psychological labels.

### Spacing

- 4 px base grid.
- Nodes use 12–16 px internal spacing.
- Panel sections use 20–24 px separation.
- Dense tables can use 8 px rows only with 44 px interactive hit regions.

### Icons

- Consistent 16/20 px stroke family.
- Icons always have labels/tooltips for semantic states.
- Avoid medical, brain, warning-triangle, or personality-symbol clichés.

### Copy

- “You wrote…” for direct source.
- “AI extracted…” for faithful structure.
- “A possibility…” for inference.
- “You confirmed…” for accepted meaning.
- “Evidence is mixed…” for contested claims.
- “Not enough context…” for abstention.

---

## 22. Instrumentation and UX success

Measure whether users understand and improve the graph, not whether they spend time.

- Time to first meaningful graph.
- Evidence inspection before accept/reject.
- Stated-vs-inferred comprehension.
- Accept/edit/reject distribution.
- Patch review completion and abandonment reason.
- Accidental move/undo frequency.
- Search success and return-to-prior-state success.
- Focus/outline usage on large graphs.
- Duplicate/merge burden.
- Rejected-claim recurrence reports.
- Keyboard versus pointer task completion.
- Accessibility task completion.
- Clarity rating before/after session.

Do not optimize node count, time spent, streaks, command volume, or emotional message volume.

---

## 23. UX acceptance criteria

The frontend design is ready for implementation when usability prototypes demonstrate:

1. At least 80% of target users correctly distinguish stated, extracted, inferred, and confirmed objects without facilitator explanation.
2. At least 90% can find supporting evidence for a selected hypothesis in one click/selection.
3. At least 85% can expand a node, review the patch, and accept only part of it.
4. Users do not mistake command output for a chatbot conversation.
5. A 10,000-object atlas remains navigable through focus, search, clusters, timeline, and outline without whole-graph display.
6. Keyboard-only users can complete every core semantic action.
7. Reduced-motion and high-contrast users receive equivalent information.
8. Version preview and restore are understood as non-destructive history.
9. Reject, archive, delete, and collapse are distinguishable in testing.
10. Cross-atlas scope is visible before every AI operation.

---

## 24. Reference basis

The shell adapts established interaction patterns documented by the referenced products:

- Figma describes its editor as a canvas with navigation and properties sidebars, with selection controlling the right-side properties panel; it also documents pan/zoom, zoom-to-selection, keyboard navigation, and version history.
- Notion documents collapsible sidebar organization, global search, keyboard-first block actions, and `/` command discovery.
- Unity Visual Scripting documents node selection and Graph Inspector behavior, reinforcing the value of explicit node properties and connection semantics.

Human Atlas deliberately applies these patterns to a stricter epistemic model: properties include evidence and uncertainty; connections are typed claims; AI output arrives as a proposed patch; and history preserves what was stated, inferred, corrected, and accepted.


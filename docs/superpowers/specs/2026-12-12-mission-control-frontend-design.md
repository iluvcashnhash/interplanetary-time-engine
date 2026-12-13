# Mission control frontend

## Intent

Make the existing educational Earth/Moon/Mars sandbox immediately understandable and visually memorable. The user asked to strengthen the frontend of the existing repository. The current Google Drive concept confirms that local knowledge and world facts must stay separate. Implementation choices below are the builder's calls under that request.

## Approach

Considered a visual-only reskin, a spatial operations dashboard, and a new 3D application. Choose the operations dashboard: it explains communication delay directly, stays lightweight, and preserves the working dependency-free TypeScript frontend. A reskin alone leaves the learning curve; a 3D rewrite adds weight without improving the core experiment.

## Experience

- A restrained dark mission-control identity, clear typography, teal Earth and warm Mars accents, a schematic communication map, and large settlement clocks.
- A top workspace pairs the communication map with simulation controls. Planet buttons change perspective; the observer control restores the complete view. A visible explanation distinguishes shared clock calculations from remote knowledge.
- Four scenario shortcuts include a short explanation and a concrete next action. Initial state remains paused and daily-life remains the default.
- The map renders only links and messages from `SimulationView`. Flight progress requires visible launch and arrival timestamps. Local outgoing signals remain unconfirmed, never showing their real remote progress.
- Settlement cards show local day progress and retain received-report ages. Message rows get progress where actually known; empty lists explain what to try.
- Preserve all existing play/jump/reset, request, link, import/export, EN/RU behavior. Add an accessible help dialog and safe keyboard shortcuts (Space, N, ?), ignored in interactive fields and dialogs.
- Keep controls usable at 320px, 390px, tablet, and desktop; respect reduced motion; retain strict CSP and literal rendering of imported/user text.

## Boundaries

No changes to simulation physics, schemas, runtime dependencies, publishing settings, or main. This is a schematic educational model, not real telemetry or ephemerides. Custom names and subset-world snapshots remain supported. The git branch and a reviewable pull request are the deliverable.

## Verification

Use focused tests for projection-safe telemetry, progress boundaries, and time formatting; extend real-browser coverage for perspective controls, scenarios, help/keyboard behavior, language and narrow layouts. Run the existing controller/browser scenarios, final typecheck and test checkpoint, plus an independent code review. Record actual results and screenshots in the repository and update the existing Drive concept after delivery.

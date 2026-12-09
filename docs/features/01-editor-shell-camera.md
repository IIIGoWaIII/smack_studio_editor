# Editor shell and camera

Scope: the `CharacterEditor` screen, its panes, the `EEditorCameraMode` 2D / 2.5D / 3D viewport, grid, floor, 3D
background, input conventions and where editor settings live. Static evidence only: the exe reflection name table,
the shipped `character.txt` corpus and the shipped ini files. Every claim is observed (a name exists) or inferred.

## What the shipped editor has

- **Root screen.** One UMG screen widget on a dedicated game mode, not separate OS windows, with all game widgets on
  `UAmpUserWidget`: `CharacterEditorScreenWidget`, `CharacterEditorGameModeInstance`, `ACharacterEditorGameMode`
  (`.?AVACharacterEditorGameMode@@`). Screen modes are `ECharacterEditorMode` = `EDITOR_Edit | EDITOR_Test |
  EDITOR_AsyncOperation | EDITOR_AnimationRigDetails` (four adjacent entries, name-table lines 36470–36473).
- **Pane host.** Panes are resizable, hideable, draggable, scrollable widgets, plus a generic option list and a
  "selected object" inspector: `UPaneListPaneWidget`, `AddAndDeletePanel`, `RefreshObjectsPane`, `SetPaneHeight`,
  `GetPaneHeight`, `HidePane`, `HidePaneAndSaveChanges`, `UDraggableUserWidget`, `UScrollPaneWidget`,
  `InitializeDraggableUserWidget`, `DraggableUserWidgetTick`, `bForceStartPos`, `ForceStartPosition`,
  `UOptionListPaneWidget`, `OptionListPane`, `SelectedObjectPane` (`SetPaneHeight`, `HidePaneAndSaveChanges`).
- **Chrome helpers.** `UGlobalFunctionalityWidget`, `DisplayWidgetAndLoadSettings`, `ShowEditorSaveReminders`
  (`DisplayWidgetAndLoadSettings`, `ShowEditorSaveReminders`).
- **Viewport is a level.** Bones, sprite layers, hitboxes and effect layers are spawned actors `BP_AnimationRigBone`,
  `BP_SpriteLayer`, `BP_Hitbox`, `BP_EffectLayer` under `/Game/Levels/CharacterEditor/`
  (`Blueprint'/Game/Levels/CharacterEditor/LevelAssets/Blueprints/BP_AnimationRigBone.BP_AnimationRigBone_C'`).
- **Animation panes.** `CharacterAnimationPane` (`SetCharacterAnimationPane`); timeline stack `UTimelineWidget`,
  `UTimelineFrameWidget`, `UTimelineParentPaneWidget`, `UTimelineTitleOptionWidget`, `TimelineParentPane`; tween
  `TweenSettingsPane` / `UTweenSettingsWidget`; actions `ActionsPane` / `UActionsPaneWidget` / `PointActionsPane`
  (`.?AVUActionsPaneWidget@@`). Per-timeline edit visibility is document data: `visibleInEditor`.
- **Rig panes.** `AnimationRigListPane` / `UAnimationRigListPaneWidget` / `BoneListPane`; authoring surface
  `AnimationRigDetailsPane` / `UAnimationRigDetailsWidget` with `EnterAnimationRigDetailsPane` /
  `ExitAnimationRigDetailsPane`; per-frame config `AnimationRigFrameConfigPane` / `UAnimationRigFrameConfigWidget`;
  bone properties split by mode into `BoneSettingsPane`, `BindBoneSettingsPane`, `PreviewBoneSettingsPane`,
  `ApplyBindPosePane`; bindings `BindingBoneListPane`, `BindingBoneTransformPane`; rows
  `UAnimationRigBoneOptionWidget` (`.?AVUAnimationRigDetailsWidget@@`, `SetBoneSettingsPane`).
- **Sprite panes.** `SpriteListPane`, `SpriteViewsPane`, `SpriteLayerPropertiesPane` /
  `USpriteLayerPropertiesPaneWidget`; sheet pane `USpriteSheetListPaneWidget` with
  `SpritesheetPaneDragToSelect`, `SpritesheetPaneAutoRemoveBackground`, `SpritesheetPaneCenterAtOrigin`,
  `SpritesheetPaneKeepPaneOpen`; painting `DrawingPane` / `UDrawingPanelWidget`; depth painting
  `DepthTexturePaneOpened` / `DepthTexturePaneClosed` (`SpriteViewsPane`, `.?AVUSpriteLayerPropertiesPaneWidget@@`).
- **Hitbox and settings panes.** `HitboxEditWidget`, `UHitboxEditPane`, `SetHitboxEditPaneWidget`,
  `CurrentHitboxDragMode`, `HitboxDragging`, `GrabLocatorEditWidget`, `UGrabLocatorEditPane`,
  `UpdateGrabLocatorDragging`, `GlobalSettingsPane` / `UCharEditorGlobalSettingsWidget` (canvas, grid, music),
  `URandomMusicComponent`, `CameraModePane` / `SetCameraModePane`, `AddContentPane`,
  `UCharacterEditorAddContentWidget`, `AddTimelinesPane`, `ReloadAddTimelinesPane` (`SetHitboxEditPaneWidget`,
  `.?AVUCharEditorGlobalSettingsWidget@@`).

## Data and settings model

**In the character document** (observed, 16/16 characters): `uniqueId, name, versionNumber, stringIsCleaned,
globalVariables, walkSpeed…maxJumps, defenseMultiplier, ySize, xSize, scale, shieldScale,
gltfNodeIndexToBoneIndexMap, animationRigs, localVariables, animationGroups, animations, globalCanvasScale,
globalCanvasOffsetX/Y/Z, eventActionLists`; each timeline adds `{timelineId, timelineType, name, enabledInGame,
visibleInEditor, animationRigUniqueId, isEffectLayer, overrideGlobalCanvasSettings, effectGlowMultiplier,
effectOpacity, effectScale, effectOffsetX/Y/Z}`.

**Not in the character document** (observed): a recursive key scan of `Ari-character_ref/character.txt` for
`/camera|grid|floor|background|layout|keybind|ortho|viewport/i` returns **0 keys**, and no `frameRate`/`fps` key
exists. All shell, camera, grid, floor, background, keybinding, layout and frame-rate state lives outside the file.

| Setting | Observed names | Home |
| --- | --- | --- |
| Grid | `CharacterEditorGridBrightnessMultiplier`, `CharacterEditorGridHueShift`, `CharacterEditorGridSaturationMultiplier`, `CharacterEditorCycleHueAutomatically`, `SetPixelGridVisible` | user-global (inferred) |
| Floor / background | `CharacterEditorHideFloor`, `UpdateFloorHiddenVisuals`, `Full3DBackgroundsEnabled`, `ignore3DBackgroundSetting` | user-global (inferred) |
| Input / layout | `CharacterEditorBackspaceWorksAsDelete`, `EditorKeyBindings`, `EditorLayout`, `CharacterEditorCreateTweensByDefault` | user-global (inferred) |
| Music | `CharacterEditorMusicEnabled`, `CharacterEditorMusicVolume` | user-global (inferred) |
| Camera | `SavedCameraMode`, `SavedZoomAmount`, `SavedViewOffset`, `CurrentCameraMode`, `DefaultCameraPosition` | user-global (inferred) |
| Frame rate | `EFixedFrameRate` = `FIXEDFRAMERATE_20FPS\|_40FPS\|_60FPS`, `GetTargetFrameRateForCharacterEditor` | user-global (inferred) |

Persistence machinery observed: `USmackGameUserSettings` (a `UGameUserSettings` subclass), `LoadSettings`,
`SaveSettings`, `SaveConfigToFile`, `GetConfigSavePath`, `DisplayWidgetAndLoadSettings`, plus the per-timeline
exception `LoadSettingsForCurrentTimeline` (`.?AVUSmackGameUserSettings@@`). The game writes stock ini files to
`%LOCALAPPDATA%\SmackStudio\Saved\Config\WindowsNoEditor\` (observed: `GameUserSettings.ini`, `Input.ini`); this
profile holds only stock `[/Script/Engine.GameUserSettings]` keys, so where the `CharacterEditor*` keys persist is
unproven; no settings struct exists in the name table either, so they are loose properties.

Camera names, observed only — no constants or defaults are recoverable: `EEditorCameraMode` =
`EDITORCAMERAMODE_2D|_25D|_3D`; `AEditorCameraPawn`, `UEditorCameraController`, `UEditorCameraMovementComponent`,
`EditorCameraComponent`, `MainEditorCamera`; movement `EditorCameraPawn_Turn`, `_TurnRate`, `_LookUp`, `_LookUpRate`,
`_MoveRight`, `_MoveForwardOrUp`, `_MoveUp`; optics `CameraOrbitDistance`, `CameraOrthoWidth`, `bIsOrthographic`,
`CameraFOV`, `NewCameraFOV`, `NewCameraLocation`, `NewCameraRotation`, `OriginalCameraLocation`,
`PreviousCameraLocation`; orbit `CamOrbitPoint`, `CamOrbitRotation`, `CamOrbitZoom`, `CamOrthoZoom`, `Zoom2D`;
viewport selectors `CameraViewportLocation`, `CameraViewportRotation`, `CameraViewportMode`; reset
`DefaultCameraPosition`, `PositionCameraAtStartingLocation`; in-editor cameras `AnimationRigDetailsCamera`,
`AnimCameraActor`; scene `PreviewWorld`, `BoundPreviewActor`, `EditorSceneCaptureComponent`,
`WorldType__InEditorWorld`; bone visuals `3DBoneObject`, `3DBoneSphere`, `RegenerateBoneVisualObjects`,
`RemoveBoneVisuals`.

## Behaviour we can infer

1. **The viewport is a live UWorld with an editor camera pawn.** `AEditorCameraPawn` +
   `UEditorCameraController` + `UEditorCameraMovementComponent`, `MainEditorCamera`, `PreviewWorld`,
   `EditorSceneCaptureComponent`, `WorldType__InEditorWorld` and the `BP_*` level assets; actor-based overlays only
   make sense over a world camera.
2. **2D = orthographic front, 2.5D = the same ortho projection at an authored angle, 3D = free pawn.** One mode
   enum; one `bIsOrthographic` + `CameraOrthoWidth` + `CameraFOV` triple (ortho width and FOV are mutually
   exclusive); an orbit triple `CamOrbitPoint/Rotation/Zoom` only a rotatable view needs; `SetInputsForCameraMode`
   swapping inputs per mode. The 2.5D yaw/pitch numbers are not recoverable.
3. **3D navigation is WASD + wheel with held-button look.** The shipped `Input.ini` maps exactly `MoveUp` (W=+1,
   S=-1), `MoveRight` (A=-1, D=+1) and the `MouseWheelUp` axis, matching `EditorCameraPawn_MoveUp`/`_MoveRight` and
   `CamOrbitZoom`/`CameraOrbitDistance`; no `Turn`/`LookUp` axis exists, so yaw/pitch come from raw delta
   (`GetInputMouseDelta`, `MouseSensitivityScale_Pitch/Yaw`).
4. **Zoom and pan are stored per mode, in canvas units.** `SavedZoomAmount`, `Zoom2D`, `CamOrthoZoom` and
   `CameraOrbitDistance` are four scalars, `SavedCameraMode` restores the mode, `SavedViewOffset` is the 2D pan;
   paired anchors `SpriteDrawingMouseCanvasStartPosition` / `SpriteDrawingMouseScreenStartPosition` plus
   `ViewPaneMousePositionMultiplierX/Y` show a screen delta being scaled per pane.
5. **The grid is a hue-shifted material plus a separate pixel grid.** `UMaterialHueShifterComponent`,
   `ApplyHueShiftToImage`, `HueShiftMultiplier`, `MaterialHueShiftParamName`,
   `CharacterEditorCycleHueAutomatically`, `SetPixelGridVisible`.
6. **Floor hiding toggles visibility, not existence.** `CharacterEditorHideFloor` + `UpdateFloorHiddenVisuals`;
   `Full3DBackgroundsEnabled` + `ignore3DBackgroundSetting` describe a backdrop call sites may suppress (lowercase
   initial suggests a parameter, not a flag).
7. **One shared drag loop: threshold → capture → dual-anchor update → release to pane.** `HitboxStartDragThreshhold`,
   `HitboxDragging`, `HitboxDragMouseStartScreenPos`, `HitboxDragMouseStartWorldPos`, `StartDraggingPane` /
   `UpdateDraggingPane` / `CustomUpdateDraggingPane` / `StopDraggingPane`, `ReleaseMouseOnPane`.
8. **Bone dragging is camera-dependent.** `EBoneDragMode` =
   `BONEDRAG_None|_2DMovement|_2DRotation|_3DRotation|_Scale|_Resize|_Spin|_Tilt|_ZPosition|_DepthOffset|_Add`: the
   `_2D*` pair matches the 2D camera, while `_3DRotation|_Tilt|_Spin|_ZPosition|_DepthOffset` match the orbit/3D
   camera and the keyframe fields `rotation, tilt, spin, rotationQuat, z, depthOffset`.
9. **Settings are user-global, not character data.** Zero matching keys in every `character.txt`, no settings struct
   in the name table, and a `USmackGameUserSettings` subclass with `LoadSettings`/`SaveSettings`;
   `LoadSettingsForCurrentTimeline` is transient UI state. Backspace-as-delete is likewise an opt-in toggle whose
   other state is delete-key-only — which side is the default is unproven.

## What our editor needs

Parity (edit a shipped character with the same ergonomics):

1. One screen of grouped, collapsible, resizable panes matching the shipped groups (animation, rig, sprite,
   hitbox/action, settings), with hidden-pane state persisted.
2. Two renderers over one scene: a 2D canvas with zoom, and a 3D scene with a free camera (WASD, wheel
   dolly, held-button orbit, orbit point/radius).
3. Two camera modes behind one switch: a fixed front view (Blender's numpad 1 — always centred on the
   character, nothing to pan or orbit) and a free 3D orbit of the same grid room. The shipped 2.5D mode is
   deliberately not rebuilt: the 3D orbit shows `z` and `depthOffset` as real separation, which is all 2.5D
   was for.
4. The grid room (floor + back wall) is drawn in both modes, with world-space cells in 3D so the wall reads
   as depth rather than as a screen overlay.
5. Bone visuals as 3D objects (joint sphere + segment) pickable in 3D, collapsing to a 2D overlay when the camera is
   2D.
6. Grid with brightness/saturation multipliers, hue shift, optional auto hue cycle, a pixel grid at high zoom and a
   floor toggle; independent full-3D background toggle.
7. Shared drag loop with press threshold, dual canvas/screen anchors, and mouse released back to the pane on exit.
8. Per-user keybindings (`EditorKeyBindings` semantics), including backspace-as-delete.
9. A settings file that never touches `character.txt`: layout, per-mode camera, grid, floor, music, keybindings.

Improvements beyond the shipped shell:

1. **Make depth visible:** side elevation inset (front/top/side) plus a depth ruler in 2.5D, with `z` and
   `depthOffset` drawn as handles on a depth axis. The shipped editor exposes depth only through
   `BONEDRAG_ZPosition` / `BONEDRAG_DepthOffset` and one orbit camera.
2. **Perspective ground grid** drawn on the floor plane plus the canvas rectangle, so scale and depth read in one
   image; keep the view-aligned grid as a 2D option.
3. **Named camera bookmarks** per mode with numeric readout instead of relying on `SavedCameraMode`.
4. **Versioned JSON settings** with one explicit schema (layout, keybindings, camera) so a stale file cannot
   silently reset a layout.
5. **One explicit pane-visibility model:** `HidePane` vs `HidePaneAndSaveChanges` implies two outcomes; use a single
   switch plus a documented reset.
6. **2.5D presets** (e.g. 15/30/45° pitch) with silhouette outlines and a front-facing-only preview toggle.

## Open questions

1. **Exact 2.5D yaw/pitch.** Test: switch to 2.5D in the shipped editor and read the camera rotation, or measure
   grid vanishing points in a screenshot.
2. **Which class owns the `CharacterEditor*` fields** (`USmackGameUserSettings` vs `ACharacterEditorGameMode`).
   Test: change grid hue, quit, diff `%LOCALAPPDATA%\SmackStudio\Saved\Config\WindowsNoEditor\*.ini` before/after.
3. **Serialized shape of `EditorLayout` / `EditorKeyBindings`.** No struct exists in the name table, so they may be
   strings or maps. Test: same ini diff after resizing a pane and rebinding a key.
4. **Does `AEditorCameraPawn` ship in the game module or a bundled plugin?** It is not `IGLE_*` prefixed, yet the
   bundled `InGameLevelEditor` plugin also has camera code (`useInGameLevelEditorCamera`, `IGLE_SetRenderViewport`).
   Test: resolve `AEditorCameraPawn::GetPackage()` in a live process.
5. **User-facing pane captions.** A whitespace + `camera|grid|floor` scan returns 3 unrelated engine strings, so
   labels live in UMG assets inside `Content/Paks`. Test: extract the pak index and read the `WBP_*` assets.
6. **Scope of `SavedViewOffset` / `SavedZoomAmount`** — global, per character, or per animation. Test: ini diff
   after panning in character A, then opening character B.
7. **Default camera constants** (`DefaultCameraPosition`, `CameraFOV`, `CameraOrthoWidth`, `CameraOrbitDistance`).
   Test: read them from a live editor camera or the level blueprint's CDO.

## Evidence

| Claim | Source | Exact string / field |
| --- | --- | --- |
| Single screen widget on a game mode | exe name table | `ACharacterEditorGameMode`, `UCharacterEditorScreenWidget`, `CharacterEditorGameModeInstance` |
| Panes resizable/hideable/draggable | exe name table | `SetPaneHeight`, `GetPaneHeight`, `HidePane`, `HidePaneAndSaveChanges`, `UDraggableUserWidget`, `UScrollPaneWidget`, `bForceStartPos` |
| Viewport is an actor-based level | exe name table | `/Game/Levels/CharacterEditor/LevelAssets/Blueprints/BP_AnimationRigBone…_C`, `BP_SpriteLayer…_C`, `BP_Hitbox…_C` |
| Three camera modes | exe name table | `EEditorCameraMode`, `EDITORCAMERAMODE_2D`, `EDITORCAMERAMODE_25D`, `EDITORCAMERAMODE_3D` |
| Mode switch is pane + input swap | exe name table | `CameraModePane`, `SetCameraModePane`, `SetCameraMode`, `SetInputsForCameraMode`, `CurrentCameraMode` |
| Camera is pawn + controller + movement | exe name table | `AEditorCameraPawn`, `UEditorCameraController`, `UEditorCameraMovementComponent`, `MainEditorCamera` |
| Camera movement inputs | exe name table | `EditorCameraPawn_Turn`, `_TurnRate`, `_LookUp`, `_LookUpRate`, `_MoveRight`, `_MoveForwardOrUp`, `_MoveUp` |
| Only WASD + wheel bound as editor axes | shipped ini | `AxisMappings=(AxisName="MoveUp",…,Key=W)`, `MoveRight…Key=A/D`, `MouseWheelUp…MouseWheelAxis` |
| Optics/orbit state + restore | exe name table | `bIsOrthographic`, `CameraFOV`, `CameraOrthoWidth`, `CameraOrbitDistance`, `CamOrbitPoint`, `CamOrbitRotation`, `CamOrbitZoom`, `CamOrthoZoom`, `Zoom2D`, `SavedCameraMode`, `SavedZoomAmount`, `SavedViewOffset`, `DefaultCameraPosition` |
| In-editor cameras and world | exe name table | `AnimationRigDetailsCamera`, `AnimCameraActor`, `PreviewWorld`, `BoundPreviewActor`, `EditorSceneCaptureComponent`, `WorldType__InEditorWorld` |
| Bones are 3D objects | exe name table | `3DBoneObject`, `3DBoneSphere`, `RegenerateBoneVisualObjects`, `RemoveBoneVisuals` |
| Grid colour is material-driven | exe name table | `CharacterEditorGridBrightnessMultiplier`, `CharacterEditorGridHueShift`, `CharacterEditorGridSaturationMultiplier`, `CharacterEditorCycleHueAutomatically`, `UMaterialHueShifterComponent`, `HueShiftMultiplier` |
| Pixel grid, floor, 3D background | exe name table | `SetPixelGridVisible`, `CharacterEditorHideFloor`, `UpdateFloorHiddenVisuals`, `Full3DBackgroundsEnabled`, `ignore3DBackgroundSetting` |
| Drag threshold + dual anchors + release | exe name table | `HitboxStartDragThreshhold`, `HitboxDragging`, `HitboxDragMouseStartScreenPos`, `HitboxDragMouseStartWorldPos`, `ReleaseMouseOnPane` |
| Screen↔canvas delta scaling | exe name table | `SpriteDrawingMouseCanvasStartPosition`, `SpriteDrawingMouseScreenStartPosition`, `ViewPaneMousePositionMultiplierX/Y` |
| Bone drag modes | exe name table | `EBoneDragMode` = `BONEDRAG_None\|_2DMovement\|_2DRotation\|_3DRotation\|_Scale\|_Resize\|_Spin\|_Tilt\|_ZPosition\|_DepthOffset\|_Add`, `CurrentBoneDragMode` |
| Editor screen modes | exe name table (lines 36470–36473) | `ECharacterEditorMode`, `EDITOR_Edit`, `EDITOR_Test`, `EDITOR_AsyncOperation`, `EDITOR_AnimationRigDetails` |
| Per-user settings class + save path | exe name table | `USmackGameUserSettings`, `LoadSettings`, `SaveSettings`, `LoadSettingsForCurrentTimeline`, `SaveConfigToFile`, `GetConfigSavePath`, `DisplayWidgetAndLoadSettings` |
| Frame rate global, three choices | exe name table + document | `EFixedFrameRate`, `FIXEDFRAMERATE_20FPS\|_40FPS\|_60FPS`, `GetTargetFrameRateForCharacterEditor`; no `frameRate` key in `character.txt` |
| No shell/camera/grid state in the character file | shipped document | 0 keys match `/camera\|grid\|floor\|background\|layout\|keybind\|ortho\|viewport/i` across the 16-character corpus |
| Character top-level keys | shipped document | `uniqueId, name, versionNumber, stringIsCleaned, globalVariables, walkSpeed, runSpeed, accel, friction, airSpeed, airFriction, airAccel, fallSpeed, fastFallSpeed, accelY, jumpSpeed, jump2Speed, maxJumps, defenseMultiplier, ySize, xSize, scale, shieldScale, gltfNodeIndexToBoneIndexMap, animationRigs, localVariables, animationGroups, animations, globalCanvasScale, globalCanvasOffsetX/Y/Z, eventActionLists` |
| Timeline edit visibility per timeline | shipped document | `animations[*].animationTimelines[*].visibleInEditor` |
| User config outside the install | installed game | `%LOCALAPPDATA%\SmackStudio\Saved\Config\WindowsNoEditor\{GameUserSettings.ini, Input.ini}` |

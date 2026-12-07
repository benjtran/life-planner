# lifesolver

lifesolver organizes tasks and training. Calendar gives a read-only overview of the week or month. Select a date to open its Tasks checklist and check off scheduled runs when you finish them. All tasks shows every deadline and the selected week's training. Under Training, assign weekdays to workout days or run types, log workout sets, and view lifting progress. Log workout opens today's scheduled session, and Finish workout saves your sets and marks the workout complete in Tasks. Saved changes support undo and redo.

Use **Add existing exercise** to share one exercise across multiple workout days. Progress combines its sets from every workout. Select **Edit workout** in Session history to correct a past session.

In **Log workout**, use **Add exercise** to add from your library, create an exercise, or start a workout on an unscheduled date. Additions and removals here apply to the selected session.

## Run on your computer

With Node.js 22 or newer, run `npm start` from this repository and open <http://127.0.0.1:4173/>. A new planner starts empty. The app has no package dependencies.

## Open on an iPhone

The hosted build is designed for a private HTTPS deployment with sign-in. It gives each signed-in account a separate planner and starts empty. It does not import the local planner. Build the Sites Worker with `npm run build:hosted`. An owner-private Sites project, a `DB` D1 binding, and the migration in `drizzle/` are required for deployment.

From the hosted address in Safari, select **Share → Add to Home Screen** and turn on **Open as Web App**. Sign in with the same account on both devices.

## Garmin Connect

Open **Health** on the hosted app and connect with a Garmin Connect Personal API key. Health shows steps, sleep duration, and calories in aligned seven-day charts ending today. **History** and the date picker let you browse earlier Garmin records.

**This week’s nutrition** covers Monday through today. Its estimated calorie balance compares logged intake with Garmin’s total burn estimate on days with both values. **Manage days** lets you exclude a date from the calorie and protein totals. MyFitnessPal sends logged calories through its Garmin link. Use **Add protein** to enter daily grams from MyFitnessPal when Garmin has no protein data.

The hosted Worker requires a Sites secret named `GARMIN_KEY_ENCRYPTION_KEY` with 32 random bytes encoded as 64 hexadecimal characters. Each Garmin key is encrypted and stored for the signed-in account. Keep this secret stable across deployments. Health reads metrics from Garmin on demand and keeps the results out of the planner database. To stop syncing, select **Disconnect Garmin** in Health. Garmin Connect can revoke the key itself.

### Local Wi-Fi preview

1. Run `npm run start:lan` on your computer while both devices are on the same trusted Wi-Fi.
2. Use the phone URL printed by the launcher. On your computer, open the pairing address printed by the launcher and read the six-digit `code`.
3. Open the phone URL in Safari and enter the pairing code. Keep the computer awake and the launcher running while you use the planner.

The planner saves to `.daymark-data/planner.json` on the computer. LAN mode uses local HTTP, so use it on a trusted private network. LAN mode shares one planner across paired browsers. For weight history, use a consistent unit for each exercise.

If the launcher selects the wrong network interface, set `DAYMARK_LAN_IP` to the computer's private Wi-Fi address. Set `DAYMARK_PORT` to choose a different port, or `DAYMARK_DATA_DIR` to store planner data in a separate directory. Do not commit a custom data directory.

## Checks

Run `npm test` for browser-script syntax and a server integration test. The test uses a temporary data directory.

# Baladatta Tamil School Attendance

Teachers use this app to record weekly attendance for Nilai 0–6 and track volunteer hours. The dashboard shows attendance history and can export a CSV.

## Run locally

From the project folder, run:

```sh
python -m http.server 8000
```

Open [http://localhost:8000](http://localhost:8000). Run the data checks with `node test-verification.js`.

## Install and use offline

Open the app on HTTPS or localhost. Use your browser’s install option, or Add to Home Screen in Safari on iPhone. Open the app online once before using it offline.

Select a flower to open a class. Sign in from the header to load the school roster, or use the local roster without signing in. Attendance is saved in the current browser. Offline changes are kept on that device and are not uploaded automatically.

## Google Sheets

The OAuth client ID and spreadsheet ID are in `js/sheets-api.js`. If you use your own setup, enable the Google Sheets API and add the app’s origin to the OAuth web client’s authorized JavaScript origins. The account you sign in with needs edit access to the spreadsheet.

The spreadsheet uses tabs named `Level0` through `Level6`, `Volunteers`, and `Logs`.
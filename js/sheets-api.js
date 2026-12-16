/**
 * Baladatta Attendance - Google Sheets API & OAuth Integration
 * Robust OAuth 2.0 via Google Identity Services & GAPI Client v4.
 */

const SheetsAPI = (() => {
  const CONFIG = {
    CLIENT_ID: "1062324886633-brv79jb9smbkrpd9iuvtj5galvhbqfqh.apps.googleusercontent.com",
    SPREADSHEET_ID: "1qnNF6HZXxWksMjJ-Z06Ovk64CWMvXFHeTieaTi8xZ5M",
    SCOPES: "https://www.googleapis.com/auth/spreadsheets",
    DISCOVERY_DOCS: ["https://sheets.googleapis.com/$discovery/rest?version=v4"],
    STORAGE_TOKEN_KEY: "baladatta_oauth_token_v1",
    STORAGE_EXPIRY_KEY: "baladatta_oauth_expiry_v1"
  };

  let tokenClient = null;
  let isGapiLoaded = false;
  let isSignedIn = false;
  let authSuccessCallback = null;
  let authErrorCallback = null;

  /**
   * Safe script loader / poller to ensure GAPI and GIS are fully ready.
   */
  function initGoogleAuth(onAuthSuccess, onAuthError) {
    authSuccessCallback = onAuthSuccess;
    authErrorCallback = onAuthError;

    checkAndInitLibraries();
  }

  function checkAndInitLibraries(retryCount = 0) {
    const hasGapi = typeof gapi !== "undefined";
    const hasGis = typeof google !== "undefined" && google.accounts && google.accounts.oauth2;

    if (hasGapi && !isGapiLoaded) {
      gapi.load("client", async () => {
        try {
          await gapi.client.init({
            discoveryDocs: CONFIG.DISCOVERY_DOCS
          });
          isGapiLoaded = true;
          console.log("[SheetsAPI] GAPI client initialized");
          restorePersistedSession();
        } catch (e) {
          console.warn("[SheetsAPI] GAPI init error:", e);
        }
      });
    }

    if (hasGis && !tokenClient) {
      try {
        tokenClient = google.accounts.oauth2.initTokenClient({
          client_id: CONFIG.CLIENT_ID,
          scope: CONFIG.SCOPES,
          callback: async (resp) => {
            if (resp.error) {
              console.error("[SheetsAPI] OAuth error:", resp);
              if (authErrorCallback) authErrorCallback(resp);
              return;
            }

            // CRITICAL FIX: Pass the token to GAPI client so requests are authenticated
            if (typeof gapi !== "undefined" && gapi.client) {
              gapi.client.setToken(resp);
            }

            isSignedIn = true;
            persistToken(resp);

            if (authSuccessCallback) authSuccessCallback(resp);
          }
        });
        console.log("[SheetsAPI] GIS Token Client initialized");
      } catch (err) {
        console.warn("[SheetsAPI] Token client init error:", err);
      }
    }

    // If external scripts are still downloading, retry every 300ms up to 20 times (6s)
    if ((!isGapiLoaded || !tokenClient) && retryCount < 20) {
      setTimeout(() => checkAndInitLibraries(retryCount + 1), 300);
    }
  }

  function persistToken(tokenResp) {
    try {
      if (tokenResp && tokenResp.access_token) {
        const expiresIn = parseInt(tokenResp.expires_in, 10) || 3500;
        const expiryTime = Date.now() + (expiresIn * 1000) - 60000; // 1 min buffer
        sessionStorage.setItem(CONFIG.STORAGE_TOKEN_KEY, JSON.stringify(tokenResp));
        sessionStorage.setItem(CONFIG.STORAGE_EXPIRY_KEY, String(expiryTime));
      }
    } catch (e) {
      console.warn("[SheetsAPI] Session token storage failed:", e);
    }
  }

  function restorePersistedSession() {
    try {
      const rawToken = sessionStorage.getItem(CONFIG.STORAGE_TOKEN_KEY);
      const rawExpiry = sessionStorage.getItem(CONFIG.STORAGE_EXPIRY_KEY);

      if (rawToken && rawExpiry) {
        const expiry = parseInt(rawExpiry, 10);
        if (Date.now() < expiry) {
          const tokenObj = JSON.parse(rawToken);
          if (typeof gapi !== "undefined" && gapi.client) {
            gapi.client.setToken(tokenObj);
            isSignedIn = true;
            console.log("[SheetsAPI] Restored active OAuth session from storage");
            if (authSuccessCallback) authSuccessCallback(tokenObj);
            return true;
          }
        } else {
          sessionStorage.removeItem(CONFIG.STORAGE_TOKEN_KEY);
          sessionStorage.removeItem(CONFIG.STORAGE_EXPIRY_KEY);
        }
      }
    } catch (e) {
      console.warn("[SheetsAPI] Restoring session failed:", e);
    }
    return false;
  }

  function signIn() {
    if (!tokenClient) {
      console.warn("[SheetsAPI] Token client not ready yet. Retrying initialization...");
      checkAndInitLibraries();
      setTimeout(() => {
        if (tokenClient) {
          tokenClient.requestAccessToken({ prompt: "consent" });
        } else {
          alert("Google Sign-In is still loading. Please check your internet connection or try again in a few seconds.");
        }
      }, 500);
      return false;
    }

    // Request access token (opens Google OAuth popup)
    tokenClient.requestAccessToken({ prompt: "" });
    return true;
  }

  function getIsSignedIn() {
    return isSignedIn;
  }

  /**
   * Fetches students from Google Sheet tab for a level.
   * If not connected or the read fails, uses the local roster.
   */
  async function fetchStudentsFromSheet(levelId, isCurrent = () => true) {
    if (!isSignedIn || !isGapiLoaded) {
      return { students: Store.getStudentsForLevel(levelId), readFailed: false };
    }
    try {
      const response = await gapi.client.sheets.spreadsheets.values.get({
        spreadsheetId: CONFIG.SPREADSHEET_ID,
        range: `${levelId}!A2:A`
      });
      const rows = response.result.values ? response.result.values.flat().filter(Boolean) : [];
      if (isCurrent()) Store.setStudentsForLevel(levelId, rows);
      return { students: rows, readFailed: false };
    } catch (err) {
      console.warn(`[SheetsAPI] Error fetching students from Sheet (${levelId}):`, err);
      return { students: Store.getStudentsForLevel(levelId), readFailed: true };
    }
  }

  // Read a complete report in one request. Keep the browser's offline records separate.
  async function fetchReport() {
    const ranges = ['Logs!A2:G', ...Store.LEVELS.map(({id}) => id + '!A2:A')];
    const response = await gapi.client.sheets.spreadsheets.values.batchGet({
      spreadsheetId: CONFIG.SPREADSHEET_ID, ranges,
      valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER'
    });
    const result = response.result.valueRanges;
    if (result.length !== ranges.length) throw Error('Incomplete report');
    const studentsMap = {};
    Store.LEVELS.forEach(({id}, i) => {
      studentsMap[id] = (result[i + 1].values || []).flat().filter(Boolean).map(String);
    });
    const logs = [];
    let skipped = 0;
    for (const row of result[0].values || []) {
      if (!row.some(value => value !== '' && value != null)) continue;
      const [day, teacher, name, status, level, submitted, hours] = row;
      // Sheets serial dates count days from 1899-12-30. Preserve the calendar day in every timezone.
      const date = typeof day === 'number' && day > 0 && day < 2958466
        ? new Date((Math.floor(day) - 25569) * 86400000).toISOString().slice(0, 10)
        : Store.formatDate(String(day || ''));
      const parsed = new Date(date + 'T00:00:00Z');
      if (!name || !Object.hasOwn(studentsMap, level) || !['Present','Absent'].includes(status)
          || !Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0,10) !== date) {
        skipped++;
        continue;
      }
      const time = typeof submitted === 'number' ? (submitted - 25569) * 86400000 : Date.parse(submitted);
      logs.push({date, teacher: String(teacher || ''), student: String(name), status, level,
        timestamp: Number.isFinite(time) ? new Date(time).toISOString() : parsed.toISOString(),
        hours: hours != null && hours !== '' && Number.isFinite(Number(hours))
          ? Number(hours) : Number(status === 'Present')});
    }
    return {studentsMap, logs, skipped};
  }

  // Keep physical row numbers, including gaps left by removals.
  async function checkedRows(level, expected) {
    const response = await gapi.client.sheets.spreadsheets.values.get({
      spreadsheetId: CONFIG.SPREADSHEET_ID, range: level + '!A2:A'
    });
    const rows = (response.result.values || []).map(([name], i) => ({name, row: i + 2}))
      .filter(entry => entry.name);
    if (rows.length !== expected.length || new Set(expected).size !== expected.length ||
        rows.some(({name}, i) => name !== expected[i])) {
      throw Error('Roster changed. Reopen the class before editing.');
    }
    return rows;
  }

  async function editRoster(level, expected, oldName, newName) {
    const rows = await checkedRows(level, expected);
    const row = oldName === null ? (rows.at(-1)?.row || 1) + 1
      : rows.find(entry => entry.name === oldName)?.row;
    if (!row) throw Error('Student no longer on roster');
    const last = level === 'Volunteers' ? 'C' : 'B';
    const rename = oldName !== null && newName !== null;
    const values = rename ? [newName] : [newName || '', '', ...(last === 'C' ? [''] : [])];
    await gapi.client.sheets.spreadsheets.values.update({
      spreadsheetId: CONFIG.SPREADSHEET_ID,
      range: level + '!A' + row + ':' + (rename ? 'A' : last) + row,
      valueInputOption: 'RAW', resource: {values: [values]}
    });
  }

  /**
   * Submits attendance for a given level and date.
   * For Volunteers, volunteerHoursMap (student->0-8) is used; 1 hr per Present week default.
   * Updates local store immediately AND appends to Google Sheets Logs tab (A-G with hours).
   */
  async function submitAttendance(levelId, dateStr, attendanceMap, teacherName, volunteerHoursMap = null) {
    const isVol = levelId === 'Volunteers';
    const students = isVol && volunteerHoursMap ? Object.keys(volunteerHoursMap) : Object.keys(attendanceMap);
    // Fallback to attendanceMap keys if volunteer map empty
    const effectiveStudents = students.length > 0 ? students : Object.keys(attendanceMap);
    const nowIso = new Date().toISOString();
    const normalizedDate = Store.getSundayString ? Store.getSundayString(Store.formatDate(dateStr)) : Store.formatDate(dateStr);

    const logEntries = effectiveStudents.map(student => {
      if (isVol) {
        const hours = volunteerHoursMap && typeof volunteerHoursMap[student] === 'number' ? volunteerHoursMap[student] : (attendanceMap[student] === 'Present' ? 1 : 0);
        const clamped = Math.max(0, Math.min(8, hours));
        return {
          date: normalizedDate,
          timestamp: nowIso,
          teacher: teacherName,
          student: student,
          status: clamped > 0 ? 'Present' : 'Absent',
          hours: clamped,
          level: levelId
        };
      }
      return {
        date: normalizedDate,
        timestamp: nowIso,
        teacher: teacherName,
        student: student,
        status: attendanceMap[student] || "Absent",
        hours: attendanceMap[student] === 'Present' ? 1 : 0,
        level: levelId
      };
    });

    // Always update local store first (immediate offline reactivity)
    Store.appendLogs(logEntries);

    let logged = false;
    if (isSignedIn && isGapiLoaded) {
      try {
        const rows = await checkedRows(levelId, Store.getStudentsForLevel(levelId));
        const byName = new Map(logEntries.map(entry => [entry.student, entry]));
        if (rows.length !== byName.size || rows.some(({name}) => !byName.has(name))) {
          throw Error('Roster changed before submission');
        }
        // 1. Append rows to Logs tab (A-G with hours)
        const sheetRows = logEntries.map(l => [
          l.date,
          l.teacher,
          l.student,
          l.status,
          l.level,
          l.timestamp,
          l.hours
        ]);

        await gapi.client.sheets.spreadsheets.values.append({
          spreadsheetId: CONFIG.SPREADSHEET_ID,
          range: `Logs!A:G`,
          valueInputOption: "RAW",
          insertDataOption: "INSERT_ROWS",
          resource: { values: sheetRows }
        });
        logged = true;

        await gapi.client.sheets.spreadsheets.values.batchUpdate({
          spreadsheetId: CONFIG.SPREADSHEET_ID,
          resource: {
            valueInputOption: 'RAW',
            data: rows.map(({name, row}) => {
              const entry = byName.get(name);
              return {range: levelId + '!B' + row + (isVol ? ':C' + row : ''),
                values: [isVol ? [entry.status, entry.hours] : [entry.status]]};
            })
          }
        });

        return { success: true, syncedWithSheet: true };
      } catch (err) {
        console.error("[SheetsAPI] Google Sheets submit error:", err);
        return { success: true, syncedWithSheet: false, logged, error: err };
      }
    }

    return { success: true, syncedWithSheet: false, offlineOnly: true };
  }

  return {
    CONFIG,
    initGoogleAuth,
    signIn,
    getIsSignedIn,
    isSignedIn: getIsSignedIn, // alias for App.init compatibility (fixes crash)
    fetchStudentsFromSheet,
    fetchReport,
    submitAttendance,
    editRoster
  };
})();

if (typeof window !== "undefined") {
  window.SheetsAPI = SheetsAPI;
}

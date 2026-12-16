// Dashboard values come from the same weekly records as the attendance screen.
const Dashboard = (() => {
  let selectedLevel = 'ALL';
  let searchQuery = '';
  let minHours = '';
  let maxHours = '';
  let activeStudent = null;
  const escape = value => AppUI.escapeHtml(value);

  let report = null;
  let source = 'Saved in this browser';
  let request = 0;
  const statsFor = level => Store.getDashboardStats(level, null, report);

  async function refresh() {
    const id = ++request;
    report = null;
    source = 'Saved in this browser';
    if (SheetsAPI.getIsSignedIn()) {
      document.getElementById('dashboardContent').textContent = 'Loading Google Sheets…';
      try {
        const data = await SheetsAPI.fetchReport();
        if (id !== request) return;
        report = data;
        source = 'Google Sheets' + (data.skipped ? ' · Skipped invalid rows (' + data.skipped + ')' : '');
      } catch (error) {
        if (id !== request) return;
        source = 'Sheets unavailable · Browser records only';
      }
    }
    render();
  }

  function init(level = 'ALL') {
    activeStudent = null;
    selectedLevel = level;
    searchQuery = minHours = maxHours = "";
    return refresh();
  }

  function setFilterLevel(level) {
    selectedLevel = level;
    searchQuery = minHours = maxHours = '';
    render();
  }

  function label(id) {
    return id === 'ALL' ? 'All classes' : id.replace('Level', 'Nilai ');
  }

  function filteredStudents(students) {
    const query = searchQuery.trim().toLowerCase();
    return students.filter(s => {
      if (!s.studentName.toLowerCase().includes(query) && !label(s.levelId).toLowerCase().includes(query)) return false;
      if (minHours !== '' && s.volunteerHours < Number(minHours)) return false;
      if (maxHours !== '' && s.volunteerHours > Number(maxHours)) return false;
      return true;
    });
  }

  function updateRecords() {
    searchQuery = document.getElementById('recordSearch').value;
    minHours = document.getElementById('volHoursMin')?.value || '';
    maxHours = document.getElementById('volHoursMax')?.value || '';
    document.getElementById('dashLedgerContainer').innerHTML = records(statsFor(selectedLevel).students);
  }

  function openPersonalDashboard(levelId, studentName) {
    activeStudent = { levelId, studentName };
    render();
    window.scrollTo(0, 0);
  }

  function backToOverview() {
    activeStudent = null;
    render();
  }

  function records(students) {
    const matches = filteredStudents(students);
    if (!matches.length) return '<p class="report-note">No matching records.</p>';
    const hours = matches.reduce((sum, s) => sum + s.volunteerHours, 0);
    const summary = selectedLevel === 'Volunteers' ? `<p class="report-note">${matches.length} volunteers · ${hours} total hours</p>` : '';
    return summary + matches.map(s => {
      const attendance = s.totalDays ? `${s.presentCount} of ${s.totalDays} weeks` : 'No records';
      const value = s.isVolunteer ? `${s.volunteerHours} hrs` : `${s.percentage}%`;
      return `<button class="dash-ledger-row" data-level="${escape(s.levelId)}" data-student="${escape(s.studentName)}"
        onclick="Dashboard.openPersonalDashboard(this.dataset.level, this.dataset.student)">
        <span class="student-initials" aria-hidden="true">${escape(AppUI.getInitials(s.studentName))}</span>
        <span class="record-name">${escape(s.studentName)}<small>${label(s.levelId)} · ${attendance}</small></span>
        <strong>${s.totalDays ? value : '—'}</strong><span aria-hidden="true">›</span>
      </button>`;
    }).join('');
  }

  function weeklyTotals(students) {
    const weeks = new Map();
    for (const student of students) {
      for (const entry of student.history) {
        const week = weeks.get(entry.date) || { date: entry.date, present: 0, total: 0 };
        week.total++;
        if (entry.status === 'Present' || (student.isVolunteer && entry.hours > 0)) week.present++;
        weeks.set(entry.date, week);
      }
    }
    return Array.from(weeks.values()).sort((a,b) => a.date.localeCompare(b.date));
  }

  function trend(weeks) {
    const recent = weeks.slice(-8);
    const dates = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric',
      year: recent[0].date.slice(0, 4) === recent[recent.length - 1].date.slice(0, 4) ? undefined : 'numeric' });
    const points = recent.map((week, index) => {
      const pct = Math.round(100 * week.present / week.total);
      const x = 8 + index * 284 / (recent.length - 1);
      const y = 108 - pct;
      const date = dates.format(new Date(week.date + 'T00:00:00'));
      return { x, y, date, pct, title: `${date} · ${week.present} of ${week.total} present (${pct}%)` };
    });
    const line = points.map(p => `${p.x},${p.y}`).join(' ');
    return `<div class="report-trend">
      <p>Last ${recent.length} recorded weeks</p>
      <svg viewBox="0 0 300 116" role="img" aria-label="${points.map(p => p.title).join(', ')}">
        <defs><linearGradient id="trendShade" x2="0" y2="1"><stop stop-color="#ffca91" stop-opacity=".38"/><stop offset="1" stop-color="#ffca91" stop-opacity="0"/></linearGradient></defs>
        <path d="M8 8H292M8 58H292M8 108H292" stroke="#ffffff38" stroke-dasharray="3 4"/>
        <polygon points="8,108 ${line} 292,108" fill="url(#trendShade)"/>
        <polyline points="${line}" stroke="#ffdbac" stroke-width="2.5" stroke-linejoin="round" fill="none"/>
        ${points.map(p => `<circle cx="${p.x}" cy="${p.y}" r="4" fill="#fff3dd"/>
          <circle cx="${p.x}" cy="${p.y}" r="15" aria-current="${p === points[points.length - 1]}" fill="transparent" tabindex="0" aria-label="${p.title}"
            onfocus="Dashboard.showWeek(this)" onpointerenter="Dashboard.showWeek(this)" onclick="Dashboard.showWeek(this)"/>`).join('')}
      </svg>
      <div class="trend-dates">${[points[0], points[points.length - 1]].map(p => `<span>${p.date}</span>`).join('')}</div>
      <output id="weekDetail">${points[points.length - 1].title}</output>
    </div>`;
  }

  function showWeek(point) {
    point.ownerSVGElement.querySelector('[aria-current="true"]')?.setAttribute('aria-current', 'false');
    point.setAttribute('aria-current', 'true');
    document.getElementById('weekDetail').textContent = point.getAttribute('aria-label');
  }

  function overview(students) {
    const weeks = weeklyTotals(students);
    if (!weeks.length) {
      return `<div class="report-hero report-empty">
        <h3>No records yet</h3>
        <p>${activeStudent ? 'No attendance recorded for this person.' : 'Save attendance to see weekly totals and trends here.'}</p>
      </div>`;
    }
    const total = weeks.reduce((sum, w) => sum + w.total, 0);
    const present = weeks.reduce((sum, w) => sum + w.present, 0);
    const rate = Math.round(100 * present / total);
    const latest = weeks[weeks.length - 1];
    const hours = students.reduce((sum, s) => sum + s.volunteerHours, 0);
    return `<div class="report-hero">
      <div class="report-gauge">
        <p>Attendance over ${weeks.length} ${weeks.length === 1 ? 'week' : 'weeks'}</p>
        <div class="rate-arc">
          <svg viewBox="0 0 200 108" aria-hidden="true">
            <path d="M8 100 A92 92 0 0 1 192 100" fill="none" stroke="#ffffff38" stroke-width="8" stroke-linecap="round"/>
            ${rate ? `<path d="M8 100 A92 92 0 0 1 192 100" fill="none" stroke="#ffcf94" stroke-width="8" stroke-linecap="round" pathLength="100" stroke-dasharray="${rate} 100"/>` : ''}
          </svg>
          <strong>${rate}%</strong>
        </div>
        <p>${present} present · ${total - present} absent</p>
      </div>
      ${weeks.length > 1 ? trend(weeks) : `<div class="report-single"><p>${Store.formatWeekDisplay(latest.date)}</p>
        <strong>${activeStudent ? (latest.present ? 'Present' : 'Absent') : latest.present + ' of ' + latest.total + ' present'}</strong>
        <p>${(activeStudent ? students[0].isVolunteer : selectedLevel === 'Volunteers')
          ? hours + ' volunteer hours' : 'Weekly trends appear after two recorded weeks.'}</p></div>`}
    </div>`;
  }

  function classComparison(students) {
    if (selectedLevel !== 'ALL') return '';
    const rows = Store.LEVELS.map(({id}) => {
      const group = students.filter(s => s.levelId === id);
      const total = group.reduce((sum, s) => sum + s.totalDays, 0);
      if (!total) return '';
      const present = group.reduce((sum, s) => sum + s.presentCount, 0);
      return `<button onclick="Dashboard.setFilterLevel('${id}')">${label(id)} · ${Math.round(100 * present / total)}%</button>`;
    }).join('');
    return rows ? `<div class="report-classes">${rows}</div>` : '';
  }

  function render() {
    const container = document.getElementById('dashboardContent');
    const { students } = statsFor(selectedLevel);
    const art = activeStudent?.levelId || selectedLevel;
    const image = art === 'ALL' ? 'traditional/temple_gopuram_study' : 'flowers/' + art;
    const artwork = new URL(`assets/${image}.jpg`, document.baseURI);
    container.style.setProperty('--report-art', `url("${artwork.href}")`);
    if (activeStudent) {
      const student = students.find(s => s.levelId === activeStudent.levelId && s.studentName === activeStudent.studentName);
      if (student) {
        container.innerHTML = personal(student);
        return;
      }
    }
    const volunteers = selectedLevel === 'Volunteers';
    container.innerHTML = `
      <div class="report-heading">
        <h2>Overview</h2>
        <select aria-label="Class" onchange="Dashboard.setFilterLevel(this.value)">
          ${['ALL', ...Store.LEVELS.map(l => l.id)].map(id => `<option value="${id}" ${id === selectedLevel ? 'selected' : ''}>${label(id)}</option>`).join('')}
        </select>
      </div>
      <p class="report-source">${students.length} ${volunteers ? 'volunteers' : selectedLevel === 'ALL' ? 'people' : 'students'} · ${source}</p>
      ${overview(students)}
      ${classComparison(students)}
      <div class="report-records">
        <div class="report-heading">
          <h3>${volunteers ? 'Volunteers' : selectedLevel === 'ALL' ? 'Students and volunteers' : 'Students'}</h3>
          <button onclick="Dashboard.exportToCsv()">Export CSV</button>
        </div>
        <div class="record-filters">
          <input type="search" id="recordSearch" placeholder="Search by name" aria-label="Search by name" value="${escape(searchQuery)}" oninput="Dashboard.updateRecords()">
          ${volunteers ? `<input type="number" min="0" id="volHoursMin" aria-label="Minimum hours" placeholder="Min hrs" value="${minHours}" oninput="Dashboard.updateRecords()">
          <input type="number" min="0" id="volHoursMax" aria-label="Maximum hours" placeholder="Max hrs" value="${maxHours}" oninput="Dashboard.updateRecords()">` : ''}
        </div>
        <div id="dashLedgerContainer">${records(students)}</div>
      </div>`;
  }

  function personal(student) {
    const months = new Map();
    let current = 0;
    let longest = 0;
    let run = 0;
    for (const [index, entry] of student.history.entries()) {
      const key = entry.date.slice(0, 7);
      const month = months.get(key) || { total: 0, present: 0, hours: 0 };
      month.total++;
      if (entry.status === 'Present') {
        month.present++;
        run++;
        longest = Math.max(longest, run);
        if (current === index) current++;
      } else {
        run = 0;
      }
      month.hours += entry.hours || 0;
      months.set(key, month);
    }
    const history = student.history.map(entry => `<div class="report-entry">
      <span>${Store.formatWeekRange(entry.date)}<small>${escape(entry.teacher || 'Teacher')}</small></span>
      <strong>${student.isVolunteer ? entry.hours + ' hrs' : escape(entry.status)}</strong>
    </div>`).join('');
    const monthly = Array.from(months, ([key, month]) => {
      const date = new Date(key + '-01T00:00:00').toLocaleDateString('en-US', {month:'long',year:'numeric'});
      return `<div class="report-entry">${date}<strong>${month.present}/${month.total} weeks${student.isVolunteer ? ' · ' + month.hours + ' hrs' : ''}</strong></div>`;
    }).join('');
    const group = statsFor(student.levelId);
    return `<button class="report-back" onclick="Dashboard.backToOverview()">← Overview</button>
      <div class="report-heading"><h2>${escape(student.studentName)}</h2></div>
      <p class="report-source">${source} · ${label(student.levelId)}${student.isVolunteer ? ' · ' + student.volunteerHours + ' hours' : ''}</p>
      ${overview([student])}
      ${history ? `<div class="report-records"><h3>Weekly history</h3>${history}
        <details><summary>Monthly breakdown and comparison</summary>
          <p class="report-note">Class attendance ${group.overallAttendanceRate}% · Current streak ${current} · Longest streak ${longest}</p>
          ${monthly}
        </details></div>` : ''}`;
  }

  function exportToCsv() {
    const stats = statsFor(selectedLevel);
    if (!stats.students || stats.students.length === 0) {
      AppUI.showToast('No student data to export.', 'info');
      return;
    }

    const exportStudents = filteredStudents(stats.students);
    if (!exportStudents.length) {
      AppUI.showToast('No matching records to export.', 'info');
      return;
    }

    const isVolView = selectedLevel === 'Volunteers';
    const isAllView = selectedLevel === 'ALL';
    const hasVolunteersInExport = exportStudents.some(s => s.isVolunteer);
    const includeHours = isVolView || (isAllView && hasVolunteersInExport);

    const headerBase = 'Level,Student Name,Present Weeks,Absent Weeks,Total Weeks,Attendance Rate';
    const header = includeHours ? headerBase + ',Volunteer Hours\n' : headerBase + '\n';
    let csvContent = 'data:text/csv;charset=utf-8,' + header;
    exportStudents.forEach(s => {
      const safeName = String(s.studentName).replace(/"/g, '""');
      const safeLevel = String(s.levelLabel).replace(/"/g, '""');
      const baseRow = `"${safeLevel}","${safeName}",${s.presentCount},${s.absentCount},${s.totalDays},"${s.totalDays ? s.percentage + "%" : ""}"`;
      if (includeHours) {
        const hours = s.isVolunteer ? s.volunteerHours : '';
        csvContent += baseRow + ',' + hours + '\n';
      } else {
        csvContent += baseRow + '\n';
      }
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    const hoursSuffix = (minHours !== '' || maxHours !== '') ? '_hrs-' + (minHours || '0') + '-' + (maxHours || 'max') : '';
    link.setAttribute('download', `baladatta_attendance_${selectedLevel}${hoursSuffix}_${Store.getTodayString()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    AppUI.showToast('CSV export started' + ((minHours !== '' || maxHours !== '') ? ' (filtered by hours)' : ''), 'success');
  }

  return { init, refresh, render, setFilterLevel, updateRecords, showWeek, openPersonalDashboard, backToOverview, exportToCsv };
})();
window.Dashboard = Dashboard;

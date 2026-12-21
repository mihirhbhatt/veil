(function () {
  'use strict';
  const $ = (selector) => document.querySelector(selector);
  const TRACKER_KEY = 'veil.framework-readiness.v1';
  const APPLICABILITY_OPTIONS = [
    ['unassessed', 'Unassessed'],
    ['in_scope', 'In scope · operator assessment'],
    ['out_of_scope', 'Out of scope · operator assessment']
  ];
  const GAP_OPTIONS = [
    ['open', 'Open'],
    ['in_progress', 'In progress'],
    ['mitigated_unverified', 'Mitigated · unverified']
  ];
  const EVIDENCE_OPTIONS = [
    ['not_started', 'Not started'],
    ['in_progress', 'In progress'],
    ['ready_unverified', 'Ready for review · unverified']
  ];
  let readinessTracker = Object.create(null);
  try {
    const stored = JSON.parse(localStorage.getItem(TRACKER_KEY) || '{}');
    if (stored && typeof stored === 'object' && !Array.isArray(stored)) readinessTracker = stored;
  } catch (error) { /* Browser storage may be unavailable in a sandboxed preview. */ }

  function addBadge(parent, count, label, variant) {
    const badge = document.createElement('div');
    badge.className = 'summary-badge' + (variant ? ' ' + variant : '');
    const value = document.createElement('strong');
    value.textContent = String(count);
    const caption = document.createElement('small');
    caption.textContent = label;
    badge.append(value, caption);
    parent.appendChild(badge);
  }

  function trackerRecord(frameworkId) {
    let record = readinessTracker[frameworkId];
    if (!record || typeof record !== 'object' || Array.isArray(record)) {
      record = { applicability: 'unassessed', gaps: {}, evidence: {} };
      readinessTracker[frameworkId] = record;
    }
    if (!record.gaps || typeof record.gaps !== 'object' || Array.isArray(record.gaps)) record.gaps = {};
    if (!record.evidence || typeof record.evidence !== 'object' || Array.isArray(record.evidence)) record.evidence = {};
    return record;
  }

  function appendTrackedList(card, framework, heading, kind, values, options, defaultValue) {
    if (!Array.isArray(values) || !values.length) return;
    const listHeading = document.createElement('strong');
    listHeading.className = 'framework-list-heading';
    listHeading.textContent = heading;
    const list = document.createElement('div');
    list.className = 'framework-tracked-list';
    values.forEach((value, index) => {
      const row = document.createElement('div');
      row.className = 'framework-tracked-row';
      const description = document.createElement('span');
      description.className = 'framework-tracked-text';
      description.textContent = value;
      const select = document.createElement('select');
      select.className = 'framework-tracker-select';
      select.setAttribute('aria-label', heading + ': ' + value);
      const record = trackerRecord(framework.id);
      const saved = record[kind][String(index)];
      for (const [optionValue, optionLabel] of options) {
        const option = document.createElement('option');
        option.value = optionValue;
        option.textContent = optionLabel;
        select.appendChild(option);
      }
      select.value = options.some(([optionValue]) => optionValue === saved) ? saved : defaultValue;
      select.addEventListener('change', () => {
        trackerRecord(framework.id)[kind][String(index)] = select.value;
        saveTracker();
      });
      row.append(description, select);
      list.appendChild(row);
    });
    card.append(listHeading, list);
  }

  function saveTracker() {
    const notice = $('#trackerNotice');
    try {
      localStorage.setItem(TRACKER_KEY, JSON.stringify(readinessTracker));
      if (notice) notice.textContent = 'Checklist saved in this browser only. Entries are self-reported and unverified; no evidence was uploaded.';
    } catch (error) {
      if (notice) notice.textContent = 'Browser storage is unavailable; changes may not persist after reload. Nothing was uploaded or verified.';
    }
  }

  function render(report) {
    const profile = report.profile || {};
    const profileRow = $('#profileRow');
    profileRow.replaceChildren();
    [profile.deployment, profile.jurisdiction, profile.data_scope].filter(Boolean).forEach((text) => {
      const chip = document.createElement('span');
      chip.className = 'profile-chip';
      chip.textContent = text;
      profileRow.appendChild(chip);
    });

    const summary = report.summary || {};
    const blockers = Number(summary.blockers || 0);
    const warnings = Number(summary.warnings || 0);
    const card = $('#overallCard');
    card.classList.remove('safe', 'warning');
    if (blockers === 0 && warnings === 0) card.classList.add('safe');
    else if (blockers === 0) card.classList.add('warning');
    $('#overallText').textContent = blockers ? 'PROTOTYPE ONLY · not approved for commercial use' : warnings ? 'Needs review before pilot' : 'Configuration checks passed · review still required';
    const frameworkCount = (report.framework_summary || {}).frameworks || (report.frameworks || []).length;
    $('#summaryText').textContent = (summary.controls || 0) + ' technical controls checked; ' + frameworkCount + ' framework readiness tracks mapped. No certifications are issued.';
    const badges = $('#summaryBadges');
    badges.replaceChildren();
    addBadge(badges, summary.controls || 0, 'CHECKS', '');
    addBadge(badges, blockers, 'BLOCKERS', blockers ? 'blocker' : '');
    addBadge(badges, warnings, 'WARNINGS', warnings ? 'warning' : '');

    const controls = $('#controlList');
    controls.replaceChildren();
    for (const item of report.controls || []) {
      const row = document.createElement('article');
      row.className = 'control-row';
      const badge = document.createElement('span');
      badge.className = 'result-badge ' + (item.result || 'warning');
      badge.textContent = item.result === 'pass' ? 'PASS' : item.result === 'blocker' ? 'BLOCKER' : 'WARN';
      const title = document.createElement('strong');
      title.className = 'control-title';
      title.textContent = item.title || item.id || 'Control';
      const detail = document.createElement('span');
      detail.className = 'control-detail';
      detail.textContent = item.detail || '';
      row.append(badge, title, detail);
      controls.appendChild(row);
    }

    const frameworkGrid = $('#frameworkGrid');
    frameworkGrid.replaceChildren();
    for (const framework of report.frameworks || []) {
      const card = document.createElement('article');
      card.className = 'framework-card';
      const head = document.createElement('div');
      head.className = 'framework-card-head';
      const title = document.createElement('h3');
      title.textContent = framework.name || framework.id || 'Framework';
      const status = document.createElement('span');
      status.className = 'framework-status';
      status.textContent = framework.status || 'NOT ASSESSED';
      head.append(title, status);
      const nature = document.createElement('p');
      nature.className = 'framework-nature';
      nature.textContent = framework.nature || '';
      const applicability = document.createElement('p');
      applicability.className = 'framework-applicability';
      applicability.textContent = framework.applicability || '';
      card.append(head, nature, applicability);

      const applicabilityRow = document.createElement('div');
      applicabilityRow.className = 'framework-applicability-row';
      const applicabilityLabel = document.createElement('label');
      applicabilityLabel.className = 'framework-list-heading';
      applicabilityLabel.textContent = 'Operator applicability assessment';
      const applicabilitySelect = document.createElement('select');
      applicabilitySelect.className = 'framework-tracker-select';
      applicabilitySelect.id = 'applicability-' + String(framework.id || 'framework').replace(/[^a-zA-Z0-9_-]/g, '-');
      applicabilityLabel.htmlFor = applicabilitySelect.id;
      applicabilitySelect.setAttribute('aria-label', 'Operator applicability assessment for ' + (framework.name || framework.id));
      const record = trackerRecord(framework.id);
      for (const [optionValue, optionLabel] of APPLICABILITY_OPTIONS) {
        const option = document.createElement('option');
        option.value = optionValue;
        option.textContent = optionLabel;
        applicabilitySelect.appendChild(option);
      }
      applicabilitySelect.value = APPLICABILITY_OPTIONS.some(([optionValue]) => optionValue === record.applicability) ? record.applicability : 'unassessed';
      applicabilitySelect.addEventListener('change', () => {
        trackerRecord(framework.id).applicability = applicabilitySelect.value;
        saveTracker();
      });
      applicabilityRow.append(applicabilityLabel, applicabilitySelect);
      card.appendChild(applicabilityRow);

      appendTrackedList(card, framework, 'Known prototype gaps', 'gaps', framework.current_gaps, GAP_OPTIONS, 'open');
      appendTrackedList(card, framework, 'Evidence checklist', 'evidence', framework.evidence_to_prepare, EVIDENCE_OPTIONS, 'not_started');

      if (framework.references && framework.references.length) {
        const references = document.createElement('div');
        references.className = 'framework-references';
        for (const reference of framework.references) {
          try {
            const url = new URL(reference.url);
            if (url.protocol !== 'https:') continue;
            const link = document.createElement('a');
            link.href = url.href;
            link.target = '_blank';
            link.rel = 'noreferrer';
            link.textContent = reference.label || 'Official reference';
            references.appendChild(link);
          } catch (error) { /* Ignore invalid link data. */ }
        }
        if (references.childElementCount) card.appendChild(references);
      }
      frameworkGrid.appendChild(card);
    }
    $('#runTime').textContent = 'Generated ' + new Date().toLocaleString();
  }

  async function load() {
    try {
      const response = await fetch('/api/security/checks', { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) throw new Error('Server returned ' + response.status);
      render(await response.json());
    } catch (error) {
      $('#overallCard').classList.remove('safe', 'warning');
      $('#overallText').textContent = 'Security report unavailable';
      $('#summaryText').textContent = 'Start the local Veil server and reload this page.';
      const controls = $('#controlList');
      controls.replaceChildren();
      const row = document.createElement('div');
      row.className = 'error-row';
      row.textContent = 'Unable to fetch the local self-check report. No chat data was requested.';
      controls.appendChild(row);
      const frameworkGrid = $('#frameworkGrid');
      if (frameworkGrid) {
        const frameworkError = document.createElement('div');
        frameworkError.className = 'error-row';
        frameworkError.textContent = 'Framework matrix unavailable until the local report can be loaded.';
        frameworkGrid.replaceChildren(frameworkError);
      }
    }
  }

  load();
})();

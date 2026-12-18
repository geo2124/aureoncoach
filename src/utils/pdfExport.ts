import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  ExecutiveKpiResult,
  OpponentTeamProfile,
  PositionDefinition,
  Possession,
  PracticeFocusItem,
  RepoBin,
  RepoClipItem,
  RosterPlayer,
  TeamAccount,
  TeamPlayerProfile,
} from '../types/aureon';
import {
  ActionExplorerRow,
  formatCoverageLabel,
  formatGameClock,
  formatOutcomeLabel,
  formatSetLabel,
  FourFactorsMetrics,
  getPlayerById,
  PlayTypeMatrixRow,
  ReadReactProfile,
  RuleCheckResult,
  SetBreakdownRow,
  ShotZoneSummary,
} from './analytics';
import { evaluatePlayerBenchmarks, formatPlayerPosition } from './benchmarks';

type PdfWithAutoTable = jsPDF & {
  lastAutoTable?: { finalY: number };
};

const BRAND_CHARCOAL: [number, number, number] = [24, 25, 29]; // #18191D
const BRAND_OBSIDIAN: [number, number, number] = [14, 15, 18]; // #0E0F12
const BRAND_GOLD: [number, number, number] = [212, 175, 55]; // #D4AF37
const PDF_GOLD_TEXT: [number, number, number] = [166, 124, 12]; // readable on white
const PDF_GREEN: [number, number, number] = [16, 150, 108]; // #10B981 darkened for white paper
const PDF_RED: [number, number, number] = [214, 48, 48]; // #EF4444 darkened for white paper
const PDF_SUBTLE_ROW: [number, number, number] = [247, 248, 250];
const PDF_BORDER: [number, number, number] = [226, 228, 233];

function sanitizeFilename(input: string): string {
  return input.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
}

function formatDateHeader(): string {
  return new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatTimestampFooter(): string {
  return new Date().toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function addBrandedHeader(
  doc: jsPDF,
  reportTitle: string,
  teamAccount: TeamAccount,
  subtitle?: string
): number {
  const pageWidth = doc.internal.pageSize.getWidth();

  // Dark charcoal header bar
  doc.setFillColor(...BRAND_CHARCOAL);
  doc.rect(0, 0, pageWidth, 28, 'F');

  // Metallic gold bottom accent rule
  doc.setFillColor(...BRAND_GOLD);
  doc.rect(0, 28, pageWidth, 1.1, 'F');

  // Platform brand mark (left)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...BRAND_GOLD);
  doc.text('AUREON COACH', 14, 11.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(210, 214, 220);
  doc.text(`${teamAccount.name} (${teamAccount.code})`, 14, 18.5);

  if (teamAccount.coachName) {
    doc.setFontSize(7.5);
    doc.setTextColor(150, 156, 166);
    doc.text(`Staff: ${teamAccount.coachName}`, 14, 23.8);
  }

  // Right side report metadata
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(255, 255, 255);
  doc.text(reportTitle, pageWidth - 14, 12.5, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(190, 195, 204);
  doc.text(formatDateHeader(), pageWidth - 14, 19, { align: 'right' });

  if (subtitle) {
    doc.setFontSize(7.5);
    doc.setTextColor(150, 156, 166);
    doc.text(subtitle, pageWidth - 14, 24, { align: 'right' });
  }

  return 36;
}

function addBrandedFooter(doc: jsPDF, teamAccount: TeamAccount): void {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const ts = formatTimestampFooter();

  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setDrawColor(...PDF_BORDER);
    doc.setLineWidth(0.3);
    doc.line(14, pageHeight - 13, pageWidth - 14, pageHeight - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(125, 132, 145);
    doc.text(
      `Aureon Coach · ${teamAccount.name} · Generated ${ts}`,
      14,
      pageHeight - 8
    );
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 14, pageHeight - 8, {
      align: 'right',
    });
  }
}

function getLastY(doc: jsPDF, fallback: number): number {
  const y = (doc as PdfWithAutoTable).lastAutoTable?.finalY;
  return typeof y === 'number' ? y : fallback;
}

function drawSectionHeading(doc: jsPDF, label: string, y: number): number {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...BRAND_OBSIDIAN);
  doc.text(label, 14, y);
  doc.setDrawColor(...BRAND_GOLD);
  doc.setLineWidth(0.6);
  doc.line(14, y + 1.8, 42, y + 1.8);
  return y + 6;
}

// 1. Formula Scorecard PDF
export function exportFormulaScorecardPdf({
  teamAccount,
  coreKpis,
  customKpis,
  possessionCount,
}: {
  teamAccount: TeamAccount;
  coreKpis: ExecutiveKpiResult[];
  customKpis: ExecutiveKpiResult[];
  possessionCount: number;
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = addBrandedHeader(
    doc,
    'Formula Scorecard',
    teamAccount,
    `${possessionCount} tracked possessions`
  );

  const allKpis = [...coreKpis, ...customKpis];
  const greenCount = allKpis.filter((k) => k.status === 'green').length;
  const yellowCount = allKpis.filter((k) => k.status === 'yellow').length;
  const redCount = allKpis.filter((k) => k.status === 'red').length;

  // Compact executive summary strip
  doc.setFillColor(...PDF_SUBTLE_ROW);
  doc.roundedRect(14, y, doc.internal.pageSize.getWidth() - 28, 12, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(...PDF_GREEN);
  doc.text(`${greenCount} GREEN`, 20, y + 7.5);
  doc.setTextColor(...PDF_GOLD_TEXT);
  doc.text(`${yellowCount} YELLOW`, 56, y + 7.5);
  doc.setTextColor(...PDF_RED);
  doc.text(`${redCount} RED ALERT`, 94, y + 7.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(80, 86, 98);
  doc.text(
    `Total Evaluated Rules: ${allKpis.length}`,
    doc.internal.pageSize.getWidth() - 20,
    y + 7.5,
    { align: 'right' }
  );
  y += 19;

  // Core KPI Table
  y = drawSectionHeading(doc, 'Game-Plan Executive KPIs', y);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Metric', 'Value', 'Status', 'Sample', 'Thresholds']],
    body: coreKpis.map((k) => [
      k.title,
      k.valueDisplay,
      k.statusLabel,
      `${k.sampleSize} clips`,
      k.thresholdSummary,
    ]),
    theme: 'plain',
    styles: {
      fontSize: 8.5,
      cellPadding: { top: 3.2, right: 3, bottom: 3.2, left: 3 },
      textColor: [30, 33, 40],
      lineColor: PDF_BORDER,
      lineWidth: { bottom: 0.2 },
    },
    headStyles: {
      fillColor: BRAND_CHARCOAL,
      textColor: [243, 208, 107],
      fontStyle: 'bold',
      fontSize: 8,
    },
    alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
    columnStyles: {
      1: { halign: 'right', fontStyle: 'bold' },
      2: { halign: 'center', fontStyle: 'bold' },
      3: { halign: 'right' },
      4: { fontSize: 7.5, textColor: [95, 102, 115] },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 2) {
        const status = coreKpis[data.row.index]?.status;
        if (status === 'green') data.cell.styles.textColor = PDF_GREEN;
        else if (status === 'yellow') data.cell.styles.textColor = PDF_GOLD_TEXT;
        else if (status === 'red') data.cell.styles.textColor = PDF_RED;
      }
    },
  });

  y = getLastY(doc, y) + 10;

  // Custom Formulas Table
  y = drawSectionHeading(doc, `Custom Coach Rules (${customKpis.length})`, y);
  if (customKpis.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(120, 126, 138);
    doc.text('No custom alert rules saved for this team workspace yet.', 14, y + 3);
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['Rule Label', 'Scope', 'Value', 'Status', 'Sample', 'Red Threshold']],
      body: customKpis.map((k) => [
        k.title,
        k.subtitle,
        k.valueDisplay,
        k.statusLabel,
        `${k.sampleSize} poss`,
        k.thresholdSummary,
      ]),
      theme: 'plain',
      styles: {
        fontSize: 8,
        cellPadding: { top: 2.8, right: 2.8, bottom: 2.8, left: 2.8 },
        textColor: [30, 33, 40],
        lineColor: PDF_BORDER,
        lineWidth: { bottom: 0.2 },
      },
      headStyles: {
        fillColor: BRAND_CHARCOAL,
        textColor: [243, 208, 107],
        fontStyle: 'bold',
        fontSize: 7.8,
      },
      alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
      columnStyles: {
        2: { halign: 'right', fontStyle: 'bold' },
        3: { halign: 'center', fontStyle: 'bold' },
        4: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 3) {
          const status = customKpis[data.row.index]?.status;
          if (status === 'green') data.cell.styles.textColor = PDF_GREEN;
          else if (status === 'yellow') data.cell.styles.textColor = PDF_GOLD_TEXT;
          else if (status === 'red') data.cell.styles.textColor = PDF_RED;
        }
      },
    });
  }

  addBrandedFooter(doc, teamAccount);
  doc.save(`${sanitizeFilename(teamAccount.code)}_Formula_Scorecard_${new Date().toISOString().slice(0, 10)}.pdf`);
}

// 2. Practice Lab Compliance PDF
export function exportPracticeLabPdf({
  teamAccount,
  allChecks,
}: {
  teamAccount: TeamAccount;
  allChecks: RuleCheckResult[];
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const rule1 = allChecks.filter((c) => c.ruleId === 'hedge-distance');
  const rule2 = allChecks.filter((c) => c.ruleId === 'weakside-tag');
  const r1Pass = rule1.filter((c) => c.passed).length;
  const r2Pass = rule2.filter((c) => c.passed).length;
  const totalPass = allChecks.filter((c) => c.passed).length;
  const broken = allChecks.filter((c) => !c.passed);
  const passPct = allChecks.length > 0 ? (totalPass / allChecks.length) * 100 : 0;

  let y = addBrandedHeader(
    doc,
    'Practice Lab Compliance',
    teamAccount,
    `Overall Pass Rate: ${passPct.toFixed(0)}%`
  );

  y = drawSectionHeading(doc, 'Rule Compliance Pass / Fail Summary', y);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Spatial Rule', 'Threshold', 'Total Reps', 'Pass', 'Broken', 'Pass %']],
    body: [
      [
        'Rule 1: Hard Hedge Distance on PnR',
        '< 1.20m',
        String(rule1.length),
        String(r1Pass),
        String(rule1.length - r1Pass),
        `${rule1.length ? ((r1Pass / rule1.length) * 100).toFixed(0) : 0}%`,
      ],
      [
        'Rule 2: Weak-side Tag Rotation',
        '<= 2.35m zone',
        String(rule2.length),
        String(r2Pass),
        String(rule2.length - r2Pass),
        `${rule2.length ? ((r2Pass / rule2.length) * 100).toFixed(0) : 0}%`,
      ],
      [
        'Overall Scrimmage Compliance',
        'Combined',
        String(allChecks.length),
        String(totalPass),
        String(broken.length),
        `${passPct.toFixed(0)}%`,
      ],
    ],
    theme: 'plain',
    styles: {
      fontSize: 8.5,
      cellPadding: { top: 3, right: 3, bottom: 3, left: 3 },
      textColor: [30, 33, 40],
      lineColor: PDF_BORDER,
      lineWidth: { bottom: 0.2 },
    },
    headStyles: {
      fillColor: BRAND_CHARCOAL,
      textColor: [243, 208, 107],
      fontStyle: 'bold',
      fontSize: 8,
    },
    alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right', textColor: PDF_GREEN, fontStyle: 'bold' },
      4: { halign: 'right', textColor: PDF_RED, fontStyle: 'bold' },
      5: { halign: 'right', fontStyle: 'bold' },
    },
  });

  y = getLastY(doc, y) + 10;
  y = drawSectionHeading(doc, `Broken Rules Requiring Film Review (${broken.length})`, y);

  if (broken.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...PDF_GREEN);
    doc.text('All tracked scrimmage reps passed automated spatial compliance.', 14, y + 3);
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['Clip', 'Clock', 'Rule', 'Set / Coverage', 'Measured', 'Detail']],
      body: broken.map((c) => {
        const bh = getPlayerById(c.possession.ball_handler_id);
        return [
          `${c.possessionId} (#${bh?.number ?? '-'})`,
          `Q${c.possession.period} ${formatGameClock(c.possession.game_clock_ms)}`,
          c.ruleId === 'hedge-distance' ? 'Hard Hedge <1.2m' : 'Weak-side Tag',
          `${formatSetLabel(c.possession.detected_set)} / ${formatCoverageLabel(c.possession.defensive_coverage)}`,
          c.measuredValue,
          c.detail,
        ];
      }),
      theme: 'plain',
      styles: {
        fontSize: 7.4,
        cellPadding: { top: 2.5, right: 2.2, bottom: 2.5, left: 2.2 },
        textColor: [35, 38, 45],
        lineColor: PDF_BORDER,
        lineWidth: { bottom: 0.2 },
        valign: 'top',
      },
      headStyles: {
        fillColor: BRAND_CHARCOAL,
        textColor: [243, 208, 107],
        fontStyle: 'bold',
        fontSize: 7.5,
      },
      alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
      columnStyles: {
        0: { cellWidth: 24, fontStyle: 'bold' },
        1: { cellWidth: 16 },
        2: { cellWidth: 26 },
        3: { cellWidth: 36 },
        4: { cellWidth: 16, halign: 'right', textColor: PDF_RED, fontStyle: 'bold' },
      },
    });
  }

  addBrandedFooter(doc, teamAccount);
  doc.save(`${sanitizeFilename(teamAccount.code)}_Practice_Compliance_${new Date().toISOString().slice(0, 10)}.pdf`);
}

// 3. Read & React Scouting Hub PDF
export function exportReadReactScoutPdf({
  teamAccount,
  player,
  profile,
  oppSetBreakdown,
}: {
  teamAccount: TeamAccount;
  player: RosterPlayer | undefined;
  profile: ReadReactProfile;
  oppSetBreakdown: SetBreakdownRow[];
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const playerLabel = player ? `#${player.number} ${player.name}` : profile.playerId;

  let y = addBrandedHeader(
    doc,
    'Read & React Scouting Report',
    teamAccount,
    `Target: ${playerLabel}`
  );

  // Player summary strip
  doc.setFillColor(...PDF_SUBTLE_ROW);
  doc.roundedRect(14, y, doc.internal.pageSize.getWidth() - 28, 16, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(...BRAND_OBSIDIAN);
  doc.text(`${playerLabel}  ${player?.position ? `(${player.position})` : ''}`, 20, y + 6.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...PDF_GOLD_TEXT);
  doc.text(player?.scoutingTag ?? 'Opponent Ball-Handler', 20, y + 12);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(40, 44, 52);
  doc.text(
    `Poss: ${profile.totalPossessions}   |   PPP: ${profile.overallPPP.toFixed(2)}   |   L ${profile.driveLeftPct.toFixed(0)}% / M ${profile.driveMiddlePct.toFixed(0)}% / R ${profile.driveRightPct.toFixed(0)}%`,
    doc.internal.pageSize.getWidth() - 20,
    y + 9.5,
    { align: 'right' }
  );
  y += 23;

  // Coverage Breakdown Table
  y = drawSectionHeading(doc, `Reaction vs. Defensive Coverage — ${playerLabel}`, y);
  if (profile.coverageRows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(120, 126, 138);
    doc.text('No ball-handler possessions logged for this player yet.', 14, y + 3);
    y += 10;
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['Coverage', 'Poss', 'Pts Allowed', 'PPP', 'Left %', 'Right %', 'TOV %']],
      body: profile.coverageRows.map((row) => [
        formatCoverageLabel(row.coverage),
        String(row.count),
        String(row.pointsAllowed),
        row.pppAllowed.toFixed(2),
        `${row.driveLeftPct.toFixed(0)}%`,
        `${row.driveRightPct.toFixed(0)}%`,
        `${row.tovRate.toFixed(0)}%`,
      ]),
      theme: 'plain',
      styles: {
        fontSize: 8.5,
        cellPadding: { top: 3, right: 3, bottom: 3, left: 3 },
        textColor: [30, 33, 40],
        lineColor: PDF_BORDER,
        lineWidth: { bottom: 0.2 },
      },
      headStyles: {
        fillColor: BRAND_CHARCOAL,
        textColor: [243, 208, 107],
        fontStyle: 'bold',
        fontSize: 8,
      },
      alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
      columnStyles: {
        1: { halign: 'right' },
        2: { halign: 'right' },
        3: { halign: 'right', fontStyle: 'bold' },
        4: { halign: 'right', textColor: PDF_GREEN },
        5: { halign: 'right', textColor: PDF_RED },
        6: { halign: 'right', textColor: PDF_GOLD_TEXT },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 3) {
          const val = profile.coverageRows[data.row.index]?.pppAllowed ?? 0;
          if (val <= 0.8) data.cell.styles.textColor = PDF_GREEN;
          else if (val >= 1.2) data.cell.styles.textColor = PDF_RED;
          else data.cell.styles.textColor = PDF_GOLD_TEXT;
        }
      },
    });
    y = getLastY(doc, y) + 10;
  }

  // Opponent Set PPP Table
  y = drawSectionHeading(doc, 'Opponent Set Frequency & Efficiency (PPP)', y);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Opponent Set', 'Reps', 'Freq %', 'Points', 'PPP', 'FG', 'TOV']],
    body: oppSetBreakdown.map((row) => [
      row.label,
      String(row.count),
      `${row.frequencyPct.toFixed(1)}%`,
      String(row.points),
      row.ppp.toFixed(2),
      `${row.fgMade}/${row.fgAtt}`,
      String(row.turnovers),
    ]),
    theme: 'plain',
    styles: {
      fontSize: 8.5,
      cellPadding: { top: 3, right: 3, bottom: 3, left: 3 },
      textColor: [30, 33, 40],
      lineColor: PDF_BORDER,
      lineWidth: { bottom: 0.2 },
    },
    headStyles: {
      fillColor: BRAND_CHARCOAL,
      textColor: [243, 208, 107],
      fontStyle: 'bold',
      fontSize: 8,
    },
    alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
      6: { halign: 'right' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 4) {
        const val = oppSetBreakdown[data.row.index]?.ppp ?? 0;
        if (val <= 0.85) data.cell.styles.textColor = PDF_GREEN;
        else if (val > 1.05) data.cell.styles.textColor = PDF_RED;
        else data.cell.styles.textColor = PDF_GOLD_TEXT;
      }
    },
  });

  addBrandedFooter(doc, teamAccount);
  doc.save(
    `${sanitizeFilename(teamAccount.code)}_Scout_${sanitizeFilename(playerLabel)}_${new Date().toISOString().slice(0, 10)}.pdf`
  );
}

// 4. Repository Bin Summary PDF
export function exportBinSummaryPdf({
  teamAccount,
  bin,
  folderName,
  items,
  possessionsMap,
}: {
  teamAccount: TeamAccount;
  bin: RepoBin;
  folderName: string | null;
  items: RepoClipItem[];
  possessionsMap: Map<string, Possession>;
}): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const subtitle = folderName ? `Folder: ${folderName} · ${items.length} clips` : `${items.length} clips`;

  let y = addBrandedHeader(doc, `Bin Summary — ${bin.name}`, teamAccount, subtitle);
  y = drawSectionHeading(doc, `Curated Clips & Coaching Notes`, y);

  if (items.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(120, 126, 138);
    doc.text('This bin does not contain any saved clips yet.', 14, y + 4);
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['ID', 'Clock', 'Set', 'Coverage', 'Handler', 'Drive', 'Outcome', 'Pts', 'Coaching Note']],
      body: items.map((item) => {
        const p = possessionsMap.get(item.possession_id);
        if (!p) {
          return [item.possession_id, '—', '—', '—', '—', '—', '—', '—', item.note || ''];
        }
        const bh = getPlayerById(p.ball_handler_id);
        return [
          p.id,
          `Q${p.period} ${formatGameClock(p.game_clock_ms)}`,
          formatSetLabel(p.detected_set),
          formatCoverageLabel(p.defensive_coverage),
          `#${bh?.number ?? '-'} ${bh?.name ?? ''}`,
          p.drive_direction,
          formatOutcomeLabel(p.outcome),
          String(p.points),
          item.note || '—',
        ];
      }),
      theme: 'plain',
      styles: {
        fontSize: 7.8,
        cellPadding: { top: 2.8, right: 2.5, bottom: 2.8, left: 2.5 },
        textColor: [30, 33, 40],
        lineColor: PDF_BORDER,
        lineWidth: { bottom: 0.2 },
        valign: 'top',
      },
      headStyles: {
        fillColor: BRAND_CHARCOAL,
        textColor: [243, 208, 107],
        fontStyle: 'bold',
        fontSize: 7.8,
      },
      alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
      columnStyles: {
        0: { cellWidth: 18, fontStyle: 'bold' },
        1: { cellWidth: 17 },
        2: { cellWidth: 26 },
        3: { cellWidth: 24 },
        4: { cellWidth: 34 },
        5: { cellWidth: 16 },
        6: { cellWidth: 24 },
        7: { cellWidth: 10, halign: 'right', fontStyle: 'bold' },
        8: { cellWidth: 'auto' },
      },
    });
  }

  addBrandedFooter(doc, teamAccount);
  doc.save(
    `${sanitizeFilename(teamAccount.code)}_Bin_${sanitizeFilename(bin.name)}_${new Date().toISOString().slice(0, 10)}.pdf`
  );
}

// 5. Analytics Suite PDF Report
export function exportAnalyticsReportPdf({
  teamAccount,
  opponentName,
  ourFactors,
  oppFactors,
  shotZones,
  matrixRows,
  mismatchAlerts,
}: {
  teamAccount: TeamAccount;
  opponentName: string;
  ourFactors: FourFactorsMetrics;
  oppFactors: FourFactorsMetrics;
  shotZones: ShotZoneSummary[];
  matrixRows: PlayTypeMatrixRow[];
  mismatchAlerts: { severity: 'emerald' | 'gold' | 'red'; title: string; detail: string }[];
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = addBrandedHeader(
    doc,
    'Game Analytics Report',
    teamAccount,
    `${teamAccount.code} vs ${opponentName}`
  );

  // 1. Four Factors Table
  y = drawSectionHeading(doc, 'Four Factors Comparison', y);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Factor', teamAccount.code, opponentName, 'Edge']],
    body: [
      [
        'Effective FG% (eFG%)',
        `${ourFactors.efgPct.toFixed(1)}%`,
        `${oppFactors.efgPct.toFixed(1)}%`,
        ourFactors.efgPct >= oppFactors.efgPct ? teamAccount.code : opponentName,
      ],
      [
        'Turnover % (TOV%, lower better)',
        `${ourFactors.tovPct.toFixed(1)}%`,
        `${oppFactors.tovPct.toFixed(1)}%`,
        ourFactors.tovPct <= oppFactors.tovPct ? teamAccount.code : opponentName,
      ],
      [
        'Offensive Rebound % (ORB%)',
        `${ourFactors.orbPct.toFixed(1)}%`,
        `${oppFactors.orbPct.toFixed(1)}%`,
        ourFactors.orbPct >= oppFactors.orbPct ? teamAccount.code : opponentName,
      ],
      [
        'Free Throw Rate (FTr)',
        `${ourFactors.ftr.toFixed(1)}%`,
        `${oppFactors.ftr.toFixed(1)}%`,
        ourFactors.ftr >= oppFactors.ftr ? teamAccount.code : opponentName,
      ],
    ],
    theme: 'plain',
    styles: {
      fontSize: 8.2,
      cellPadding: { top: 2.6, right: 3, bottom: 2.6, left: 3 },
      textColor: [30, 33, 40],
      lineColor: PDF_BORDER,
      lineWidth: { bottom: 0.2 },
    },
    headStyles: {
      fillColor: BRAND_CHARCOAL,
      textColor: [243, 208, 107],
      fontStyle: 'bold',
      fontSize: 7.8,
    },
    alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
    columnStyles: {
      1: { halign: 'right', fontStyle: 'bold' },
      2: { halign: 'right' },
      3: { halign: 'center', fontStyle: 'bold' },
    },
  });

  y = getLastY(doc, y) + 8;

  // 2. Shot Zones Table
  y = drawSectionHeading(doc, 'FIBA Half-Court Shot Zone Efficiency', y);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Zone', 'FGM / FGA', 'FG%', 'Shot Share', 'Zone Temp']],
    body: shotZones.map((z) => [
      z.label,
      `${z.makes}/${z.attempts}`,
      `${z.fgPct.toFixed(1)}%`,
      `${z.sharePct.toFixed(1)}%`,
      z.grade.toUpperCase(),
    ]),
    theme: 'plain',
    styles: {
      fontSize: 8,
      cellPadding: { top: 2.4, right: 2.8, bottom: 2.4, left: 2.8 },
      textColor: [30, 33, 40],
      lineColor: PDF_BORDER,
      lineWidth: { bottom: 0.2 },
    },
    headStyles: {
      fillColor: BRAND_CHARCOAL,
      textColor: [243, 208, 107],
      fontStyle: 'bold',
      fontSize: 7.6,
    },
    alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right', fontStyle: 'bold' },
      3: { halign: 'right' },
      4: { halign: 'center', fontStyle: 'bold' },
    },
    didParseCell: (data) => {
      if (data.section === 'body' && data.column.index === 4) {
        const grade = shotZones[data.row.index]?.grade;
        if (grade === 'hot') data.cell.styles.textColor = PDF_GREEN;
        else if (grade === 'cold') data.cell.styles.textColor = PDF_RED;
        else data.cell.styles.textColor = PDF_GOLD_TEXT;
      }
    },
  });

  y = getLastY(doc, y) + 8;

  // 3. Play-Type & Action PPP Matrix
  y = drawSectionHeading(doc, 'Play-Type & Recurring Action PPP Matrix', y);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Type', 'Category', 'Freq %', 'Poss', 'Pts', 'PPP', 'eFG%', 'TOV%']],
    body: matrixRows.slice(0, 14).map((r) => [
      r.label,
      r.category,
      `${r.frequencyPct.toFixed(1)}%`,
      String(r.possessions),
      String(r.points),
      r.ppp.toFixed(2),
      `${r.efgPct.toFixed(1)}%`,
      `${r.tovPct.toFixed(1)}%`,
    ]),
    theme: 'plain',
    styles: {
      fontSize: 7.6,
      cellPadding: { top: 2.2, right: 2.4, bottom: 2.2, left: 2.4 },
      textColor: [30, 33, 40],
      lineColor: PDF_BORDER,
      lineWidth: { bottom: 0.2 },
    },
    headStyles: {
      fillColor: BRAND_CHARCOAL,
      textColor: [243, 208, 107],
      fontStyle: 'bold',
      fontSize: 7.4,
    },
    alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right', fontStyle: 'bold' },
      6: { halign: 'right' },
      7: { halign: 'right' },
    },
  });

  y = getLastY(doc, y) + 8;

  // 4. Lineup Mismatch Alerts
  if (y > 245) {
    doc.addPage();
    y = 20;
  }
  y = drawSectionHeading(doc, '5-Man Lineup Tactical Mismatch Alerts', y);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Alert', 'Tactical Insight']],
    body:
      mismatchAlerts.length > 0
        ? mismatchAlerts.map((a) => [a.title, a.detail])
        : [['Balanced Matchup', 'No critical height, spacing, or foul-target mismatches triggered.']],
    theme: 'plain',
    styles: {
      fontSize: 7.8,
      cellPadding: { top: 2.4, right: 2.6, bottom: 2.4, left: 2.6 },
      textColor: [30, 33, 40],
      lineColor: PDF_BORDER,
      lineWidth: { bottom: 0.2 },
    },
    headStyles: {
      fillColor: BRAND_CHARCOAL,
      textColor: [243, 208, 107],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
    columnStyles: {
      0: { cellWidth: 52, fontStyle: 'bold' },
    },
  });

  addBrandedFooter(doc, teamAccount);
  doc.save(
    `${sanitizeFilename(teamAccount.code)}_Analytics_Report_${new Date().toISOString().slice(0, 10)}.pdf`
  );
}

// 6. Locker-Room 2-Page Matchup & Game Plan Packet PDF
export function exportGamePlanPacketPdf({
  teamAccount,
  opponent,
  opponentPlayers,
  positions,
  topOpponentActions,
}: {
  teamAccount: TeamAccount;
  opponent: OpponentTeamProfile;
  opponentPlayers: TeamPlayerProfile[];
  positions: PositionDefinition[];
  topOpponentActions: ActionExplorerRow[];
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const matchupTitle = `${teamAccount.name} vs. ${opponent.name}`;

  // PAGE 1: Executive Matchup Overview, Head Coach Tendencies & Top 3 Opponent Actions
  let y = addBrandedHeader(
    doc,
    'Matchup & Game Plan Packet',
    teamAccount,
    matchupTitle
  );

  // Matchup Banner Strip
  doc.setFillColor(...PDF_SUBTLE_ROW);
  doc.roundedRect(14, y, doc.internal.pageSize.getWidth() - 28, 16, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...BRAND_OBSIDIAN);
  doc.text(matchupTitle.toUpperCase(), 20, y + 6.8);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...PDF_GOLD_TEXT);
  doc.text(
    `Opponent Head Coach: ${opponent.headCoach.name}  ·  ${opponent.headCoach.systemStyle}`,
    20,
    y + 12.2
  );
  y += 22;

  // Head Coach Tendencies Summary
  y = drawSectionHeading(doc, `Head Coach Tendencies — ${opponent.headCoach.name}`, y);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['Tactical Dimension', 'Scouting Intel & Triggers']],
    body: [
      ['System Style', opponent.headCoach.systemStyle],
      ['Full-Court Press Rate', `${opponent.headCoach.fullCourtPressPct}% of possessions`],
      ['Zone vs. Man Triggers', opponent.headCoach.zoneVsManTriggers],
      ['Timeout Threshold', opponent.headCoach.timeoutThreshold],
      ['Foul Up-3 Rule', opponent.headCoach.foulUpThreeRule],
      ['End-of-Game Style', opponent.headCoach.endOfGameStyle],
      [
        'Primary ATO Calls',
        opponent.headCoach.atoFavorites
          .map((a) => `${a.label} (${formatSetLabel(a.setFilter)})`)
          .join('  ·  ') || '—',
      ],
      [
        'SLOB / BLOB Sets',
        opponent.headCoach.slobBlobSets
          .map((s) => `${s.label} [${s.category}]`)
          .join('  ·  ') || '—',
      ],
    ],
    theme: 'plain',
    styles: {
      fontSize: 8,
      cellPadding: { top: 2.6, right: 3, bottom: 2.6, left: 3 },
      textColor: [30, 33, 40],
      lineColor: PDF_BORDER,
      lineWidth: { bottom: 0.2 },
      valign: 'top',
    },
    headStyles: {
      fillColor: BRAND_CHARCOAL,
      textColor: [243, 208, 107],
      fontStyle: 'bold',
      fontSize: 7.8,
    },
    alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
    columnStyles: {
      0: { cellWidth: 44, fontStyle: 'bold', textColor: [45, 50, 60] },
    },
  });

  y = getLastY(doc, y) + 10;

  // Top 3 Recurring Opponent Actions
  y = drawSectionHeading(doc, 'Top 3 Recurring Opponent Actions (Action Decomposition)', y);
  const top3 = topOpponentActions.slice(0, 3);
  if (top3.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(120, 126, 138);
    doc.text('No recurring opponent actions logged yet.', 14, y + 3);
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['Action', 'Possessions', 'Distinct Sets', 'Sets Deployed In', 'PPP', 'eFG%', 'TOV%']],
      body: top3.map((a) => [
        a.label,
        String(a.possessionCount),
        String(a.distinctSetCount),
        a.sets.map((s) => formatSetLabel(s)).join(', '),
        a.ppp.toFixed(2),
        `${a.efgPct.toFixed(1)}%`,
        `${a.tovPct.toFixed(1)}%`,
      ]),
      theme: 'plain',
      styles: {
        fontSize: 8,
        cellPadding: { top: 2.8, right: 2.5, bottom: 2.8, left: 2.5 },
        textColor: [30, 33, 40],
        lineColor: PDF_BORDER,
        lineWidth: { bottom: 0.2 },
      },
      headStyles: {
        fillColor: BRAND_CHARCOAL,
        textColor: [243, 208, 107],
        fontStyle: 'bold',
        fontSize: 7.6,
      },
      alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
      columnStyles: {
        0: { fontStyle: 'bold' },
        1: { halign: 'right' },
        2: { halign: 'right' },
        4: { halign: 'right', fontStyle: 'bold' },
        5: { halign: 'right' },
        6: { halign: 'right' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 4) {
          const val = top3[data.row.index]?.ppp ?? 0;
          if (val >= 1.05) data.cell.styles.textColor = PDF_RED;
          else if (val <= 0.85) data.cell.styles.textColor = PDF_GREEN;
          else data.cell.styles.textColor = PDF_GOLD_TEXT;
        }
      },
    });
  }

  // PAGE 2: Opponent Personnel Scouting Sheet
  doc.addPage();
  let y2 = addBrandedHeader(
    doc,
    'Opponent Personnel Scouting Sheet',
    teamAccount,
    `${opponent.name} (${opponent.code}) · ${opponentPlayers.length} Players`
  );

  y2 = drawSectionHeading(doc, `${opponent.name} Roster & Position-Weighted Warnings`, y2);

  const sortedRoster = [...opponentPlayers].sort((a, b) => a.number - b.number);
  autoTable(doc, {
    startY: y2,
    margin: { left: 14, right: 14 },
    head: [['#', 'Player', 'Pos', 'Ht / Hand', 'PPG / 3P% / FT%', 'Position Warnings & Tags', 'Key Scouting Notes']],
    body: sortedRoster.map((pl) => {
      const badges = evaluatePlayerBenchmarks(pl, positions);
      const warningBadges = badges
        .filter((b) => b.grade === 'red' || b.grade === 'emerald')
        .map((b) => `${b.metric}: ${b.label}`);
      const combinedTags = [...warningBadges, ...pl.tags.slice(0, 3)].join(' · ') || 'Balanced Profile';

      return [
        `#${pl.number}`,
        pl.name,
        formatPlayerPosition(pl),
        `${pl.heightCm}cm / ${pl.dominantHand[0]}`,
        `${pl.stats.ppg.toFixed(1)} / ${pl.stats.threePct.toFixed(0)}% / ${pl.stats.ftPct.toFixed(0)}%`,
        combinedTags,
        pl.scoutingNote || '—',
      ];
    }),
    theme: 'plain',
    styles: {
      fontSize: 7.4,
      cellPadding: { top: 2.5, right: 2, bottom: 2.5, left: 2 },
      textColor: [30, 33, 40],
      lineColor: PDF_BORDER,
      lineWidth: { bottom: 0.2 },
      valign: 'top',
    },
    headStyles: {
      fillColor: BRAND_CHARCOAL,
      textColor: [243, 208, 107],
      fontStyle: 'bold',
      fontSize: 7.3,
    },
    alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
    columnStyles: {
      0: { cellWidth: 10, fontStyle: 'bold' },
      1: { cellWidth: 28, fontStyle: 'bold' },
      2: { cellWidth: 16 },
      3: { cellWidth: 20 },
      4: { cellWidth: 25, halign: 'right' },
      5: { cellWidth: 42 },
      6: { cellWidth: 'auto' },
    },
  });

  addBrandedFooter(doc, teamAccount);
  doc.save(
    `${sanitizeFilename(teamAccount.code)}_GamePlan_${sanitizeFilename(opponent.code)}_${new Date().toISOString().slice(0, 10)}.pdf`
  );
}

// 7. Next Practice Focus Plan PDF
export function exportPracticePlanPdf({
  teamAccount,
  focusItems,
  possessionsMap,
}: {
  teamAccount: TeamAccount;
  focusItems: PracticeFocusItem[];
  possessionsMap: Map<string, Possession>;
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = addBrandedHeader(
    doc,
    'Next Practice Focus Plan',
    teamAccount,
    `${focusItems.length} Game-to-Practice Teaching Themes`
  );

  y = drawSectionHeading(doc, 'Priority Teaching Themes & Drill Prescriptions', y);

  if (focusItems.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(120, 126, 138);
    doc.text('No focus themes queued yet. Send Red KPI alerts or Broken Rules to populate this plan.', 14, y + 4);
  } else {
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['Focus Theme', 'Origin', 'Trigger', 'Top 3 Teaching Clips', 'Coach Drill Note']],
      body: focusItems.map((item) => {
        const clipSummary = item.clipIds
          .slice(0, 3)
          .map((cid) => {
            const p = possessionsMap.get(cid);
            if (!p) return cid;
            return `${p.id} (Q${p.period} ${formatGameClock(p.game_clock_ms)} · ${formatSetLabel(p.detected_set)})`;
          })
          .join('\n');

        return [
          `${item.title}\n${item.summary}`,
          item.sourceType === 'formula_red' ? 'Red KPI Alert' : 'Broken Rule',
          item.metricValue,
          clipSummary || '—',
          item.drillNote || 'Assign 5v5 shell & PnR reps.',
        ];
      }),
      theme: 'plain',
      styles: {
        fontSize: 7.6,
        cellPadding: { top: 2.8, right: 2.4, bottom: 2.8, left: 2.4 },
        textColor: [30, 33, 40],
        lineColor: PDF_BORDER,
        lineWidth: { bottom: 0.2 },
        valign: 'top',
      },
      headStyles: {
        fillColor: BRAND_CHARCOAL,
        textColor: [243, 208, 107],
        fontStyle: 'bold',
        fontSize: 7.5,
      },
      alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
      columnStyles: {
        0: { cellWidth: 44, fontStyle: 'bold' },
        1: { cellWidth: 22 },
        2: { cellWidth: 18, halign: 'right', textColor: PDF_RED, fontStyle: 'bold' },
        3: { cellWidth: 48 },
        4: { cellWidth: 'auto' },
      },
    });
  }

  addBrandedFooter(doc, teamAccount);
  doc.save(
    `${sanitizeFilename(teamAccount.code)}_Practice_Focus_Plan_${new Date().toISOString().slice(0, 10)}.pdf`
  );
}

// 8. Shareable Player Portal — Personal Matchup Game Plan PDF (Mobile-Optimized Compact Sheet)
export function exportPlayerPortalPdf({
  teamAccount,
  opponent,
  player,
  alerts,
  clips,
  positions,
  binTitle,
}: {
  teamAccount: TeamAccount;
  opponent: OpponentTeamProfile | null;
  player: TeamPlayerProfile | null;
  alerts: { label: string; detail: string; tone: 'red' | 'gold' | 'emerald' | 'blue' }[];
  clips: Possession[];
  positions: PositionDefinition[];
  binTitle?: string | null;
}): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const title = player
    ? `Player Scout: #${player.number} ${player.name}`
    : binTitle
    ? `Film Packet: ${binTitle}`
    : 'Matchup Game Plan';
  const subtitle = opponent ? `vs. ${opponent.name} (${opponent.code})` : undefined;
  let y = addBrandedHeader(doc, title, teamAccount, subtitle);

  if (player) {
    // Matchup Identity Card
    const benchmarks = evaluatePlayerBenchmarks(player, positions);
    doc.setFillColor(...PDF_SUBTLE_ROW);
    doc.setDrawColor(...PDF_BORDER);
    doc.setLineWidth(0.35);
    doc.roundedRect(14, y, pageWidth - 28, 28, 2.5, 2.5, 'FD');

    // Left Jersey Accent Badge
    doc.setFillColor(...BRAND_CHARCOAL);
    doc.roundedRect(19, y + 4.5, 19, 19, 2.5, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(...BRAND_GOLD);
    doc.text(`#${player.number}`, 28.5, y + 16.2, { align: 'center' });

    // Player details
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...BRAND_OBSIDIAN);
    doc.text(player.name, 43, y + 10.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(75, 82, 95);
    const totalInches = Math.round(player.heightCm / 2.54);
    const imperial = `${Math.floor(totalInches / 12)}'${totalInches % 12}"`;
    doc.text(
      `${formatPlayerPosition(player)}  ·  ${player.heightCm} cm (${imperial})  ·  ${player.dominantHand} Hand${
        opponent ? `  ·  ${opponent.name}` : ''
      }`,
      43,
      y + 16.2
    );

    // Core Stat Line
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...BRAND_CHARCOAL);
    doc.text(
      `PPG ${player.stats.ppg.toFixed(1)}   |   FG ${player.stats.fgPct.toFixed(0)}%   |   3PT ${player.stats.threePct.toFixed(0)}%   |   FT ${player.stats.ftPct.toFixed(0)}%   |   AST ${player.stats.ast.toFixed(1)}   |   TOV ${player.stats.tov.toFixed(1)}`,
      43,
      y + 22.8
    );

    y += 35;

    // Position-Weighted Matchup Alerts
    y = drawSectionHeading(doc, 'Defensive Matchup Keys & Alerts', y);
    autoTable(doc, {
      startY: y,
      margin: { left: 14, right: 14 },
      head: [['Directive', 'Scouting Key & Position-Weighted Read']],
      body: alerts.map((a) => [a.label.toUpperCase(), a.detail]),
      theme: 'plain',
      styles: {
        fontSize: 8.5,
        cellPadding: { top: 3, right: 3, bottom: 3, left: 3 },
        textColor: [30, 33, 40],
        lineColor: PDF_BORDER,
        lineWidth: { bottom: 0.2 },
      },
      headStyles: {
        fillColor: BRAND_CHARCOAL,
        textColor: [243, 208, 107],
        fontStyle: 'bold',
        fontSize: 8,
      },
      alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
      columnStyles: {
        0: { cellWidth: 42, fontStyle: 'bold' },
        1: { cellWidth: 'auto' },
      },
      didParseCell: (data) => {
        if (data.section === 'body' && data.column.index === 0) {
          const tone = alerts[data.row.index]?.tone;
          if (tone === 'red') data.cell.styles.textColor = PDF_RED;
          else if (tone === 'emerald') data.cell.styles.textColor = PDF_GREEN;
          else if (tone === 'blue') data.cell.styles.textColor = [37, 99, 235];
          else data.cell.styles.textColor = PDF_GOLD_TEXT;
        }
      },
    });
    y = getLastY(doc, y + 18) + 8;

    // Position Benchmark Summary & Coach Note
    if (benchmarks.length > 0) {
      y = drawSectionHeading(doc, 'Position-Relative Benchmarks', y);
      autoTable(doc, {
        startY: y,
        margin: { left: 14, right: 14 },
        head: [['Metric', 'Value', 'Grade', 'Assessment']],
        body: benchmarks.map((b) => [
          b.metric,
          b.valueDisplay,
          b.label,
          b.detail,
        ]),
        theme: 'plain',
        styles: {
          fontSize: 8,
          cellPadding: { top: 2.5, right: 2.8, bottom: 2.5, left: 2.8 },
          textColor: [30, 33, 40],
          lineColor: PDF_BORDER,
          lineWidth: { bottom: 0.2 },
        },
        headStyles: {
          fillColor: BRAND_CHARCOAL,
          textColor: [243, 208, 107],
          fontStyle: 'bold',
          fontSize: 7.6,
        },
        alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
        columnStyles: {
          0: { cellWidth: 20, fontStyle: 'bold' },
          1: { cellWidth: 18, halign: 'right', fontStyle: 'bold' },
          2: { cellWidth: 36, fontStyle: 'bold' },
          3: { cellWidth: 'auto' },
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.column.index === 2) {
            const g = benchmarks[data.row.index]?.grade;
            if (g === 'emerald') data.cell.styles.textColor = PDF_GREEN;
            else if (g === 'red') data.cell.styles.textColor = PDF_RED;
            else data.cell.styles.textColor = PDF_GOLD_TEXT;
          }
        },
      });
      y = getLastY(doc, y + 16) + 8;
    }

    if (player.scoutingNote) {
      doc.setFillColor(255, 251, 235);
      doc.setDrawColor(...BRAND_GOLD);
      doc.setLineWidth(0.4);
      doc.roundedRect(14, y, pageWidth - 28, 16, 2, 2, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(...PDF_GOLD_TEXT);
      doc.text('COACH PRE-GAME NOTE', 18, y + 5.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.3);
      doc.setTextColor(35, 38, 46);
      const splitNote = doc.splitTextToSize(player.scoutingNote, pageWidth - 36);
      doc.text(splitNote.slice(0, 2), 18, y + 10.8);
      y += 23;
    }
  }

  // Tagged Film Strip Table
  y = drawSectionHeading(doc, `Tagged Film Strip (${clips.length} Clips)`, y);
  autoTable(doc, {
    startY: y,
    margin: { left: 14, right: 14 },
    head: [['#', 'Clip / Clock', 'Set / Action', 'Coverage', 'Direction', 'Result']],
    body: clips.map((c, idx) => {
      const actionLabel = c.actions && c.actions.length > 0
        ? c.actions.slice(0, 2).map((a) => a.type.replace(/_/g, ' ')).join(', ')
        : '';
      return [
        String(idx + 1),
        `${c.id}\nQ${c.period} ${formatGameClock(c.game_clock_ms)}`,
        actionLabel
          ? `${formatSetLabel(c.detected_set)}\n${actionLabel}`
          : formatSetLabel(c.detected_set),
        formatCoverageLabel(c.defensive_coverage),
        c.drive_direction,
        `${formatOutcomeLabel(c.outcome)}${c.points > 0 ? ` (+${c.points})` : ''}`,
      ];
    }),
    theme: 'plain',
    styles: {
      fontSize: 7.8,
      cellPadding: { top: 2.6, right: 2.4, bottom: 2.6, left: 2.4 },
      textColor: [30, 33, 40],
      lineColor: PDF_BORDER,
      lineWidth: { bottom: 0.2 },
    },
    headStyles: {
      fillColor: BRAND_CHARCOAL,
      textColor: [243, 208, 107],
      fontStyle: 'bold',
      fontSize: 7.5,
    },
    alternateRowStyles: { fillColor: PDF_SUBTLE_ROW },
    columnStyles: {
      0: { cellWidth: 9, fontStyle: 'bold', halign: 'center' },
      1: { cellWidth: 26, fontStyle: 'bold' },
      2: { cellWidth: 46 },
      3: { cellWidth: 26 },
      4: { cellWidth: 22 },
      5: { cellWidth: 'auto', fontStyle: 'bold' },
    },
  });

  addBrandedFooter(doc, teamAccount);
  const slug = player
    ? `${player.number}_${sanitizeFilename(player.name)}`
    : sanitizeFilename(binTitle ?? 'Matchup');
  doc.save(
    `${sanitizeFilename(teamAccount.code)}_Scout_${slug}_${new Date().toISOString().slice(0, 10)}.pdf`
  );
}



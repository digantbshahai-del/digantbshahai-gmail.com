import ExcelJS from 'exceljs';
import type { FinanceRole } from '../src/types.ts';
import { getDefaultWorkbookTitle, getTodayIso, sanitizeHttpUrl } from './research.ts';

function sanitizeExcelText(value: string): string {
  const trimmed = (value ?? '').trim();
  // Prevent Excel formula injection from untrusted web content
  if (/^[=+\-@\t\r]/.test(trimmed)) {
    return `'${trimmed}`;
  }
  return trimmed;
}

export function sanitizeWorkbookFilename(title: string): string {
  const cleaned = title
    .replace(/[^a-zA-Z0-9\-_ ]/g, '')
    .trim()
    .slice(0, 100);
  return `${cleaned || getDefaultWorkbookTitle()}.xlsx`;
}

function estimateRowHeight(bullets: string[], title: string): number {
  const wrappedLines = bullets.reduce((sum, bullet) => {
    const chars = bullet.length + 2;
    return sum + Math.max(1, Math.ceil(chars / 56));
  }, 0);
  const titleLines = Math.max(1, Math.ceil((title.length || 1) / 28));
  const lines = Math.max(wrappedLines, titleLines, 2);
  return Math.min(220, Math.max(38, lines * 15 + 14));
}

export async function generateExcelWorkbookBuffer(params: {
  title?: string;
  roles: FinanceRole[];
}): Promise<{ buffer: Uint8Array; filename: string; title: string }> {
  const title =
    typeof params.title === 'string' && params.title.trim()
      ? params.title.trim().slice(0, 120)
      : getDefaultWorkbookTitle();
  const filename = sanitizeWorkbookFilename(title);
  const roles = params.roles;

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'FinExec Mumbai';
  workbook.created = new Date();
  workbook.modified = new Date();

  // Tab 1: Exact 10-column Senior Finance Roles sheet
  const mainSheet = workbook.addWorksheet('Senior Finance Roles', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  mainSheet.columns = [
    { header: 'Job Title', key: 'jobTitle', width: 32 },
    { header: 'Company Name', key: 'companyName', width: 25 },
    { header: 'Industry / Sector', key: 'industry', width: 22 },
    { header: 'Specific Location', key: 'location', width: 20 },
    { header: 'Source Type', key: 'sourceType', width: 22 },
    { header: 'Source / Firm Name', key: 'sourceFirmName', width: 24 },
    { header: 'Date Posted', key: 'datePosted', width: 16 },
    { header: 'Experience / Compensation', key: 'experienceCompensation', width: 26 },
    { header: 'Key Requirements Summary', key: 'keyRequirements', width: 58 },
    { header: 'Direct Application URL', key: 'applicationUrl', width: 18 },
  ];

  const headerBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FF0F172A' } },
    bottom: { style: 'thin', color: { argb: 'FF0F172A' } },
    left: { style: 'thin', color: { argb: 'FF334155' } },
    right: { style: 'thin', color: { argb: 'FF334155' } },
  };

  const cellBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFF1F5F9' } },
    right: { style: 'thin', color: { argb: 'FFF1F5F9' } },
  };

  // Format header row
  const headerRow = mainSheet.getRow(1);
  headerRow.height = 30;
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    cell.font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.alignment = {
      vertical: 'middle',
      horizontal: 'left',
      wrapText: true,
    };
    cell.border = headerBorder;
  });

  // Enable Excel AutoFilter on all 10 columns
  mainSheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: 10 },
  };

  // Populate data rows
  roles.forEach((role, idx) => {
    const cleanBullets = role.keyRequirements
      .map((req) => req.replace(/^•\s*/, '').trim())
      .filter(Boolean);
    const bulletText = cleanBullets.map((req) => `• ${req}`).join('\n');
    const cleanUrl = sanitizeHttpUrl(role.applicationUrl);

    const row = mainSheet.addRow({
      jobTitle: sanitizeExcelText(role.jobTitle),
      companyName: sanitizeExcelText(role.companyName),
      industry: sanitizeExcelText(role.industry),
      location: sanitizeExcelText(role.location),
      sourceType: sanitizeExcelText(role.sourceType),
      sourceFirmName: sanitizeExcelText(role.sourceFirmName),
      datePosted: sanitizeExcelText(role.datePosted),
      experienceCompensation: sanitizeExcelText(role.experienceCompensation),
      keyRequirements: sanitizeExcelText(bulletText),
      applicationUrl: cleanUrl ? { text: 'Apply Here', hyperlink: cleanUrl } : 'Not Available',
    });

    row.height = estimateRowHeight(cleanBullets, role.jobTitle);
    const isAlt = idx % 2 === 1;

    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      if (isAlt) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
      cell.border = cellBorder;
      cell.alignment = {
        vertical: 'top',
        horizontal: colNumber === 10 ? 'center' : 'left',
        wrapText: true,
      };
      if (colNumber === 10 && cleanUrl) {
        cell.font = {
          name: 'Calibri',
          size: 10,
          bold: true,
          underline: true,
          color: { argb: 'FF1E3A8A' },
        };
      } else {
        cell.font = {
          name: 'Calibri',
          size: 10,
          bold: colNumber === 1,
          color: { argb: 'FF0F172A' },
        };
      }
    });
  });

  // Tab 2: Live Source Summary using Excel COUNTIF & SUM formulas
  const summarySheet = workbook.addWorksheet('Source Summary', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });

  summarySheet.columns = [
    { header: 'Source Type', key: 'sourceType', width: 28 },
    { header: 'Verified Roles Found', key: 'count', width: 22 },
    { header: 'Share of Total', key: 'share', width: 18 },
    { header: 'Priority Rule', key: 'note', width: 32 },
  ];

  const lastRow = Math.max(roles.length + 1, 2);

  const summaryHeader = summarySheet.getRow(1);
  summaryHeader.height = 28;
  summaryHeader.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    cell.font = {
      name: 'Calibri',
      size: 10,
      bold: true,
      color: { argb: 'FFFFFFFF' },
    };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
    cell.border = headerBorder;
  });

  const summaryEntries: Array<{
    sourceType: string;
    formula: string;
    shareFormula: string;
    note: string;
  }> = [
    {
      sourceType: 'Company Website',
      formula: `COUNTIF('Senior Finance Roles'!$E$2:$E$${lastRow},"Company Website")`,
      shareFormula: 'IF($B$5>0,B2/$B$5,0)',
      note: 'Primary (preferred on dedup)',
    },
    {
      sourceType: 'Executive Search Firm',
      formula: `COUNTIF('Senior Finance Roles'!$E$2:$E$${lastRow},"Executive Search Firm")`,
      shareFormula: 'IF($B$5>0,B3/$B$5,0)',
      note: 'Secondary',
    },
    {
      sourceType: 'Job Portal',
      formula: `COUNTIF('Senior Finance Roles'!$E$2:$E$${lastRow},"Job Portal")`,
      shareFormula: 'IF($B$5>0,B4/$B$5,0)',
      note: 'Tertiary',
    },
  ];

  summaryEntries.forEach((entry, idx) => {
    const row = summarySheet.addRow({
      sourceType: entry.sourceType,
      count: {
        formula: entry.formula,
        result: roles.filter((r) => r.sourceType === entry.sourceType).length,
      },
      share: {
        formula: entry.shareFormula,
        result:
          roles.length > 0
            ? roles.filter((r) => r.sourceType === entry.sourceType).length / roles.length
            : 0,
      },
      note: entry.note,
    });
    row.height = 24;
    row.eachCell((cell, colNumber) => {
      cell.border = cellBorder;
      cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF0F172A' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colNumber === 2 || colNumber === 3 ? 'right' : 'left',
      };
      if (colNumber === 3) {
        cell.numFmt = '0.0%';
      }
      if (idx % 2 === 1) {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFF8FAFC' },
        };
      }
    });
  });

  const totalRow = summarySheet.addRow({
    sourceType: 'Total Verified Roles',
    count: { formula: 'SUM(B2:B4)', result: roles.length },
    share: { formula: 'IF(B5>0,SUM(C2:C4),0)', result: roles.length > 0 ? 1 : 0 },
    note: `Generated ${getTodayIso()}`,
  });
  totalRow.height = 26;
  totalRow.eachCell((cell, colNumber) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF1F5F9' },
    };
    cell.border = cellBorder;
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.alignment = {
      vertical: 'middle',
      horizontal: colNumber === 2 || colNumber === 3 ? 'right' : 'left',
    };
    if (colNumber === 3) {
      cell.numFmt = '0.0%';
    }
  });

  const rawBuffer = await workbook.xlsx.writeBuffer();
  return {
    buffer: new Uint8Array(rawBuffer),
    filename,
    title,
  };
}

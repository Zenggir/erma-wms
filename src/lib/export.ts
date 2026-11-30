'use client';
// Экспорт таблиц в Excel (exceljs) и PDF (pdfmake со шрифтом Roboto — поддерживает кириллицу)

export interface Column<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
  width?: number;      // ширина в символах для Excel
  align?: 'left' | 'right' | 'center';
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const stamp = () => new Date().toLocaleString('ru-RU', { timeZone: 'Asia/Almaty' });

export async function exportXlsx<T>(filename: string, title: string, cols: Column<T>[], rows: T[], subtitle?: string) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'WMS';
  const ws = wb.addWorksheet('Отчёт', { pageSetup: { orientation: cols.length > 6 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.addRow([title]).font = { bold: true, size: 14 };
  ws.addRow([subtitle ? `${subtitle} · сформировано ${stamp()}` : `Сформировано ${stamp()}`]).font = { color: { argb: 'FF64748B' } };
  ws.addRow([]);
  const header = ws.addRow(cols.map((c) => c.header));
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF132A59' } };
    cell.alignment = { vertical: 'middle', wrapText: true };
  });
  rows.forEach((r) => {
    const row = ws.addRow(cols.map((c) => {
      const v = c.value(r);
      return v === null || v === undefined ? '' : v;
    }));
    row.eachCell((cell) => { cell.border = { bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } } }; });
  });
  cols.forEach((c, i) => { ws.getColumn(i + 1).width = c.width ?? Math.min(50, Math.max(10, c.header.length + 4)); });
  ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: cols.length } };
  ws.views = [{ state: 'frozen', ySplit: 4 }];
  const buf = await wb.xlsx.writeBuffer();
  download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename.endsWith('.xlsx') ? filename : filename + '.xlsx');
}

export async function exportPdf<T>(filename: string, title: string, cols: Column<T>[], rows: T[], subtitle?: string) {
  const pdfMakeMod = await import('pdfmake/build/pdfmake');
  const fontsMod = await import('pdfmake/build/vfs_fonts');
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfMake: any = (pdfMakeMod as any).default ?? pdfMakeMod;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const f: any = fontsMod;
  pdfMake.vfs = f?.default?.pdfMake?.vfs ?? f?.pdfMake?.vfs ?? f?.default?.vfs ?? f?.vfs ?? f?.default ?? f;

  const body = [
    cols.map((c) => ({ text: c.header, style: 'th' })),
    ...rows.map((r) => cols.map((c) => {
      const v = c.value(r);
      return { text: v === null || v === undefined ? '' : String(v), alignment: c.align ?? (typeof v === 'number' ? 'right' : 'left') };
    })),
  ];
  const doc = {
    pageSize: 'A4',
    pageOrientation: cols.length > 6 ? 'landscape' : 'portrait',
    pageMargins: [28, 36, 28, 36],
    content: [
      { text: title, style: 'h1' },
      { text: `${subtitle ? subtitle + ' · ' : ''}Сформировано ${stamp()}`, style: 'sub' },
      {
        table: { headerRows: 1, widths: cols.map((_, i) => (i === 0 && cols.length > 3 ? 'auto' : '*')), body },
        layout: {
          fillColor: (i: number) => (i === 0 ? '#132a59' : i % 2 === 0 ? '#f8fafc' : null),
          hLineColor: () => '#e2e8f0', vLineColor: () => '#e2e8f0',
        },
      },
    ],
    footer: (page: number, count: number) => ({ text: `Стр. ${page} из ${count}`, alignment: 'right', margin: [0, 8, 28, 0], fontSize: 8, color: '#64748b' }),
    styles: {
      h1: { fontSize: 14, bold: true, margin: [0, 0, 0, 2] },
      sub: { fontSize: 8, color: '#64748b', margin: [0, 0, 0, 10] },
      th: { bold: true, color: '#ffffff', fontSize: 8 },
    },
    defaultStyle: { fontSize: 8 },
  };
  pdfMake.createPdf(doc).download(filename.endsWith('.pdf') ? filename : filename + '.pdf');
}

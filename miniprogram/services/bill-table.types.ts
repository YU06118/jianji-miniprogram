export interface BillTableRow {
  fields: string[];
  index: number;
  error?: 'UNCLOSED_QUOTE';
}

export interface ParsedBillTable {
  headers: string[];
  rows: BillTableRow[];
  prelude: string[];
  source: 'csv' | 'xlsx' | 'xls' | 'pdf' | 'paste';
}

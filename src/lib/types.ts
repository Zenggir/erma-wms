export type Role = 'admin' | 'manager' | 'storekeeper';
export type OperationType = 'receipt' | 'issue' | 'return' | 'adjustment' | 'transfer' | 'reversal' | 'opening';
export type OperationStatus = 'pending' | 'posted' | 'rejected';
export type StockStatus = 'ok' | 'low' | 'out';

export interface Profile {
  id: string;
  full_name: string;
  login: string | null;
  role: Role;
  phone: string | null;
  is_active: boolean;
  created_at: string;
}

export interface StockRow {
  id: string;
  sku: string | null;
  name_ru: string;
  name_zh: string | null;
  name_extra: string | null;
  category_id: string | null;
  category_name: string | null;
  equipment_type: string | null;
  equipment_name: string | null;
  unit_code: string;
  min_qty: number;
  location_id: string | null;
  location_name: string | null;
  location_note: string | null;
  specs: string | null;
  description: string | null;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
  last_receipt_at: string | null;
  qr_token: string;
  qty_available: number;
  qty_damaged: number;
  stock_status: StockStatus;
  photo_path: string | null;
}

export interface OperationRow {
  id: string;
  number: string;
  type: OperationType;
  status: OperationStatus;
  warehouse_id: string;
  warehouse_name: string;
  occurred_at: string;
  supplier_id: string | null;
  supplier_name: string | null;
  company_id: string | null;
  company_name: string | null;
  company_bin: string | null;
  recipient_name: string | null;
  recipient_phone: string | null;
  basis: string | null;
  invoice_number: string | null;
  reason: string | null;
  comment: string | null;
  related_operation_id: string | null;
  related_number: string | null;
  reversed_by_id: string | null;
  reversed_by_number: string | null;
  inventory_check_id: string | null;
  created_by: string;
  created_by_name: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_comment: string | null;
  items_count: number;
  total_qty: number;
  attachments_count: number;
}

export interface OperationItemRow {
  id: string;
  operation_id: string;
  line_no: number;
  product_id: string;
  quantity: number;
  delta: number;
  stock_kind: 'available' | 'damaged';
  condition: 'good' | 'damaged' | null;
  price: number | null;
  stock_before: number | null;
  stock_after: number | null;
  source_item_id: string | null;
  comment: string | null;
  number: string;
  type: OperationType;
  status: OperationStatus;
  occurred_at: string;
  company_id: string | null;
  company_name: string | null;
  supplier_id: string | null;
  supplier_name: string | null;
  created_by: string;
  created_by_name: string | null;
  reversed_by_id: string | null;
  invoice_number: string | null;
  recipient_name: string | null;
  basis: string | null;
  reason: string | null;
  name_ru: string;
  name_zh: string | null;
  sku: string | null;
  unit_code: string;
}

export interface Company {
  id: string;
  name: string;
  bin: string | null;
  contact_person: string | null;
  phone: string | null;
  address: string | null;
  comment: string | null;
  is_active: boolean;
  created_at: string;
}

export type Supplier = Company & { country: string | null };

export interface Attachment {
  id: string;
  path: string;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  kind: 'product_photo' | 'photo' | 'invoice' | 'document';
  operation_id: string | null;
  product_id: string | null;
  uploaded_by: string;
  created_at: string;
}

export interface RefItem { id: string; name: string; is_active: boolean }

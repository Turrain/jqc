import type { FilterOutput } from '../filterBuilder/filterBuilder';

// ─── Data types ───

export interface RowData {
    id: string | number;
    [key: string]: any;
}

export interface EditorOption {
    value: string;
    label: string;
}

export type EditorType = 'text' | 'select' | 'date' | 'number' | 'autocomplete';
export type SortDir = 'asc' | 'desc';
export type Density = 'compact' | 'cozy' | 'comfortable';

export interface ColumnDef {
    key: string;
    label: string;
    width: number;
    minWidth: number;
    sortable: boolean;
    visible: boolean;
    editable: boolean;
    editorType?: EditorType;
    options?: string[] | EditorOption[];
    groupable?: boolean;
    render?: (value: any, row: RowData) => string | JQuery;
    getValue?: (row: RowData) => any;
    getDisplayValue?: (row: RowData) => string;
}

export interface EditingCell {
    rowId: string | number;
    colKey: string;
}

export interface TableState {
    columns: ColumnDef[];
    sortKey: string | null;
    sortDir: SortDir;
    searchQuery: string;
    page: number;
    perPage: number;
    selectedIds: Set<string | number>;
    dirtyData: Map<string | number, Record<string, any>>;
    editingCell: EditingCell | null;
    groupBy: string | null;
    collapsedGroups: Set<string>;
    density: Density;
    striped: boolean;
}

export interface BatchChange {
    [colKey: string]: any;
}

// ─── Event types ───

export enum TableEvent {
    Render = 'render',
    StateChange = 'statechange',
    SelectionChange = 'selectionchange',
    DirtyChange = 'dirtychange',
    EditStart = 'editstart',
    EditCommit = 'editcommit',
    EditCancel = 'editcancel',
    Sort = 'sort',
    Search = 'search',
    PageChange = 'pagechange',
    ColumnReorder = 'columnreorder',
    ColumnResize = 'columnresize',
    ColumnVisibility = 'columnvisibility',
    GroupChange = 'groupchange',
    RowCreate = 'rowcreate',
    BatchApply = 'batchapply',
    Toast = 'toast',
}

export interface ToastPayload {
    message: string;
    type: 'success' | 'info' | 'warn';
}

export interface FetchParams {
    page: number;
    perPage: number;
    sortKey: string | null;
    sortDir: SortDir;
    search: string;
    filter: FilterOutput | null;
}

export interface FetchResult {
    data: RowData[];
    total: number;
}

export interface FocusedCell {
    rowId: string | number;
    colKey: string;
}

export interface TableOptions {
    container: HTMLElement | string;
    columns: ColumnDef[];
    data?: RowData[];
    perPage?: number;
    density?: Density;
    storageKey?: string;
    allowRowAdd?: boolean;
    allowGrouping?: boolean;
    title?: string;
    locale?: string;
    filterFields?: { id: string; label: string; type: string; options?: any[]; fetchOptions?: any; allowCreate?: boolean }[];
    onFetch?: (params: FetchParams) => Promise<FetchResult>;
    onCellEdit?: (row: RowData, colKey: string, newValue: any, oldValue: any) => Promise<boolean>;
    onRowAdd?: (values: Record<string, any>) => Promise<RowData | null>;
    onRowCreated?: ($row: JQuery, row: RowData) => void;
}

import { Component, DestroyRef, inject, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { formatDate, formatTime } from '../../shared/format';
import { TimeEntryService } from '../../services/time-entry.service';
import { CustomerService } from '../../services/customer.service';
import { ProjectService } from '../../services/project.service';
import { TimeEntry } from '../../models/time-entry.model';
import { Customer } from '../../models/customer.model';
import { Project } from '../../models/project.model';

@Component({
    selector: 'app-time-entry-list',
    imports: [CommonModule, RouterLink, FormsModule],
    template: `
    <div class="page-container">
      <div class="page-header">
        <div>
          <h1>Time Entries</h1>
          <p class="subtitle">Track and manage your billable hours</p>
        </div>
        <a routerLink="/time-entries/new" class="btn-primary">+ Log Time</a>
      </div>
    
      <div class="filters">
        <div class="filter-row">
          <div class="filter-group">
            <label class="filter-label">From</label>
            <input type="date" class="form-control" [(ngModel)]="dateFrom" (ngModelChange)="filterEntries()">
          </div>
          <div class="filter-group">
            <label class="filter-label">To</label>
            <input type="date" class="form-control" [(ngModel)]="dateTo" (ngModelChange)="filterEntries()">
          </div>
          <div class="filter-group">
            <label class="filter-label">Customer</label>
            <select class="form-control" [(ngModel)]="customerFilter" (ngModelChange)="filterEntries()">
              <option value="">All Customers</option>
              @for (c of customers; track c) {
                <option [value]="c.id">{{ c.companyName }}</option>
              }
            </select>
          </div>
          <div class="filter-group">
            <label class="filter-label">Status</label>
            <select class="form-control" [(ngModel)]="statusFilter" (ngModelChange)="filterEntries()">
              <option value="">All Statuses</option>
              <option value="unbilled">Unbilled</option>
              <option value="billed">Billed</option>
              <option value="paid">Paid</option>
            </select>
          </div>
        </div>
      </div>
    
      @if (!loading && filteredEntries.length > 0) {
        <div class="summary-bar">
          <div class="summary-entries">
            <span class="summary-label">Entries</span>
            <span class="summary-value" data-summary="entries">{{ filteredEntries.length }}</span>
          </div>
          <!-- Hours and amounts share one grid: a row for each, a column for total, billed and unbilled.
               On a narrow screen the CSS turns the grid on its side (see .summary-table), so it fits a phone.
               The roles keep it a table for screen readers when the CSS changes how it is displayed.
               The Status filter's "Billed" means billed only; this column also counts paid entries, so its heading says so. -->
          <table class="summary-table" role="table" aria-label="Hours and amounts for the filtered entries">
            <thead role="rowgroup">
              <tr role="row" class="row-head">
                <td role="cell" class="col-label"></td>
                <th role="columnheader" scope="col" class="col-total">Total</th>
                <th role="columnheader" scope="col" class="col-billed">Billed / Paid</th>
                <th role="columnheader" scope="col" class="col-unbilled unbilled">Unbilled</th>
              </tr>
            </thead>
            <tbody role="rowgroup">
              <tr role="row" class="row-hours">
                <th role="rowheader" scope="row" class="col-label">Hours</th>
                <td role="cell" class="col-total" data-summary="hours-total">{{ totalHours }}</td>
                <td role="cell" class="col-billed" data-summary="hours-billed">{{ billedHours }}</td>
                <td role="cell" class="col-unbilled unbilled" data-summary="hours-unbilled">{{ unbilledHours }}</td>
              </tr>
              <tr role="row" class="row-amount">
                <th role="rowheader" scope="row" class="col-label">Amount</th>
                <td role="cell" class="col-total" data-summary="amount-total">
                  @if (ratesLoaded) { {{ totalAmount | currency }} } @else { <ng-container *ngTemplateOutlet="amountLoading" /> }
                </td>
                <td role="cell" class="col-billed" data-summary="amount-billed">
                  @if (ratesLoaded) { {{ billedAmount | currency }} } @else { <ng-container *ngTemplateOutlet="amountLoading" /> }
                </td>
                <td role="cell" class="col-unbilled unbilled" data-summary="amount-unbilled">
                  @if (ratesLoaded) { {{ unbilledAmount | currency }} } @else { <ng-container *ngTemplateOutlet="amountLoading" /> }
                </td>
              </tr>
            </tbody>
          </table>
          <!-- Screen readers say "Loading", not "horizontal ellipsis". -->
          <ng-template #amountLoading><span aria-hidden="true">…</span><span class="sr-only">Loading</span></ng-template>
          <p class="summary-note rates-note">Amounts use today's hourly rates, so a billed amount may differ from its invoice.</p>
          @if (ratesLoaded && entriesWithoutRate > 0) {
            <p class="summary-note no-rate-note">
              {{ entriesWithoutRate }} {{ entriesWithoutRate === 1 ? 'entry has' : 'entries have' }} no hourly rate and {{ entriesWithoutRate === 1 ? 'is' : 'are' }} counted as $0
            </p>
          }
        </div>
      }
    
      @if (loading) {
        <div class="loading-state">
          <div class="loading-spinner"></div>
          <p>Loading time entries...</p>
        </div>
      }
    
      @if (!loading && filteredEntries.length === 0) {
        <div class="empty-state">
          <h3>No time entries found</h3>
          @if (dateFrom || dateTo || customerFilter || statusFilter) {
            <p>Try adjusting your filters</p>
          }
          @if (!dateFrom && !dateTo && !customerFilter && !statusFilter) {
            <p>Start logging your billable hours</p>
          }
          @if (!dateFrom && !dateTo && !customerFilter && !statusFilter) {
            <a routerLink="/time-entries/new" class="btn-primary">+ Log Time</a>
          }
        </div>
      }
    
      @if (!loading && filteredEntries.length > 0) {
        <!-- On a narrow screen the table scrolls sideways inside this box, so the page itself does not.
             tabindex lets a keyboard user scroll it in Safari, which does not make scroll boxes focusable. -->
        <div class="table-scroll" tabindex="0" role="region" aria-label="Time entries">
        <table class="data-table">
          <thead>
            <tr>
              <th class="sortable" (click)="sortBy('date')">Date <span class="sort-icon">{{ getSortIcon('date') }}</span></th>
              <th class="sortable" (click)="sortBy('startTime')">Time <span class="sort-icon">{{ getSortIcon('startTime') }}</span></th>
              <th class="sortable" (click)="sortBy('durationHours')">Hours <span class="sort-icon">{{ getSortIcon('durationHours') }}</span></th>
              <th class="sortable" (click)="sortBy('customer')">Customer <span class="sort-icon">{{ getSortIcon('customer') }}</span></th>
              <th class="sortable" (click)="sortBy('project')">Project <span class="sort-icon">{{ getSortIcon('project') }}</span></th>
              <th>Description</th>
              <th class="sortable" (click)="sortBy('status')">Status <span class="sort-icon">{{ getSortIcon('status') }}</span></th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            @for (entry of filteredEntries; track entry) {
              <tr>
                <td class="date-cell">{{ formatDate(entry.date) }}</td>
                <td class="time-cell">{{ formatTime(entry.startTime) }} - {{ formatTime(entry.endTime) }}</td>
                <td class="hours-cell">{{ entry.durationHours }}</td>
                <td>{{ getCustomerName(entry.customerId) }}</td>
                <td>{{ getProjectName(entry.projectId) }}</td>
                <td class="desc-cell">
                  @if (entry.description) {
                    <span>{{ entry.description }}</span>
                  }
                  @if (!entry.description) {
                    <span class="text-muted">—</span>
                  }
                </td>
                <td>
                  <span class="status-badge"
                    [class.unbilled]="entry.status === 'unbilled'"
                    [class.billed]="entry.status === 'billed'"
                    [class.paid]="entry.status === 'paid'">
                    {{ entry.status | titlecase }}
                  </span>
                </td>
                <td class="actions">
                  @if (entry.status === 'unbilled') {
                    <a [routerLink]="['/time-entries', entry.id, 'edit']" class="btn-action">Edit</a>
                  }
                  @if (entry.status === 'unbilled') {
                    <button class="btn-action btn-action-danger" (click)="confirmDelete(entry)">Delete</button>
                  }
                  @if (entry.status !== 'unbilled') {
                    <span class="text-muted">Locked</span>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
        </div>
      }
    
      <!-- Delete confirmation modal -->
      @if (entryToDelete) {
        <div class="modal-overlay" (click)="entryToDelete = null">
          <div class="modal-content" (click)="$event.stopPropagation()">
            <h3>Delete Time Entry</h3>
            <p>Are you sure you want to delete the time entry for <strong>{{ formatDate(entryToDelete.date) }}</strong> ({{ entryToDelete.durationHours }} hrs)?</p>
            <div class="modal-actions">
              <button class="btn-secondary" (click)="entryToDelete = null">Cancel</button>
              <button class="btn-danger" (click)="deleteEntry()">Delete</button>
            </div>
          </div>
        </div>
      }
    </div>
    `,
    changeDetection: ChangeDetectionStrategy.Eager,
    styles: [`
    @import '../../../styles/tokens';
    @import '../../../styles/mixins';

    .page-container {
      max-width: $container-lg;
      margin: 0 auto;
      // The narrow layout below follows the width this page has, not the window, because the sidebar also takes space.
      container: time-entries / inline-size;
    }

    .page-header {
      @include flex-between;
      margin-bottom: $spacing-xl;

      h1 {
        font-size: $font-size-3xl;
        font-weight: $font-weight-bold;
        color: $color-text-primary;
        margin: 0;
      }

      .subtitle {
        color: $color-text-muted;
        margin: $spacing-xs 0 0 0;
      }
    }

    .btn-primary { @include button-primary; text-decoration: none; }
    .btn-secondary { @include button-secondary; }
    .btn-danger { @include button-danger; }

    .filters {
      background: $color-white;
      border-radius: $card-border-radius;
      box-shadow: $card-shadow;
      padding: $spacing-base;
      margin-bottom: $spacing-xl;
    }

    .filter-row {
      display: flex;
      gap: $spacing-base;
      flex-wrap: wrap;
    }

    .filter-group {
      display: flex;
      flex-direction: column;
      gap: $spacing-xs;
      flex: 1;
      min-width: 150px;

      .filter-label {
        font-size: $font-size-sm;
        font-weight: $font-weight-semibold;
        color: $color-text-secondary;
        text-transform: uppercase;
        letter-spacing: $letter-spacing-wide;
      }

      .form-control {
        @include form-control;
      }

      select.form-control {
        appearance: auto;
      }
    }

    .summary-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      column-gap: $spacing-xl;
      row-gap: $spacing-sm;
      padding: $spacing-md $spacing-lg;
      background: $color-white;
      border-radius: $card-border-radius;
      box-shadow: $card-shadow;
      margin-bottom: $spacing-lg;
    }

    .summary-label,
    .summary-table th {
      font-size: $font-size-sm;
      font-weight: $font-weight-semibold;
      color: $color-text-muted;
      text-transform: uppercase;
      letter-spacing: $letter-spacing-wide;
    }

    .summary-entries {
      display: flex;
      flex-direction: column;
      gap: $spacing-xs;
      padding-right: $spacing-xl;
      border-right: $border-width-thin solid $color-border;

      .summary-value {
        font-size: $font-size-xl;
        font-weight: $font-weight-bold;
        color: $color-text-primary;
      }
    }

    .summary-table {
      border-collapse: collapse;

      th, td {
        padding: $spacing-xs $spacing-base;
        text-align: right;
        white-space: nowrap;
      }

      th[scope='row'] {
        text-align: left;
        padding-left: 0;
      }

      tbody td {
        font-size: $font-size-md;
        font-weight: $font-weight-bold;
        color: $color-text-primary;
        font-variant-numeric: tabular-nums;
      }

      // tbody td.unbilled is needed: Angular's style scoping makes "tbody td" above stronger than ".unbilled".
      // The darker orange keeps about 5:1 contrast on white (WCAG AA) at these small sizes.
      .unbilled,
      tbody td.unbilled {
        color: $color-warning-darker;
      }
    }

    .sr-only { @include sr-only; }

    .summary-note {
      flex-basis: 100%;
      margin: 0;
      font-size: $font-size-xs;
      color: $color-text-muted;
    }

    .table-scroll {
      background: $color-white;
      border-radius: $card-border-radius;
      box-shadow: $card-shadow;
      overflow-x: auto;
    }

    .data-table {
      width: 100%;
      border-collapse: collapse;

      th, td {
        padding: $spacing-md $spacing-base;
        text-align: left;
        border-bottom: $border-width-thin solid $color-border;
      }

      th {
        font-weight: $font-weight-semibold;
        color: $color-text-secondary;
        font-size: $font-size-sm;
        text-transform: uppercase;
        letter-spacing: $letter-spacing-wide;
        background: $color-gray-50;

        &.sortable {
          cursor: pointer;
          user-select: none;
          white-space: nowrap;

          &:hover { color: $color-primary; }

          .sort-icon {
            opacity: 0.4;
            font-size: $font-size-xs;
            margin-left: $spacing-xs;
          }
        }
      }

      tbody tr {
        transition: $transition-background;

        &:hover { background: $color-bg-hover; }
        &:last-child td { border-bottom: none; }
      }
    }

    .date-cell {
      font-weight: $font-weight-semibold;
      white-space: nowrap;
    }

    .time-cell {
      font-family: monospace;
      font-size: $font-size-sm;
      white-space: nowrap;
    }

    .hours-cell {
      font-weight: $font-weight-bold;
      color: $color-primary;
    }

    .desc-cell {
      max-width: 200px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .text-muted { color: $color-text-muted; }

    .status-badge {
      @include badge-base;

      &.unbilled {
        background: $color-warning-light;
        color: $color-warning-text;
      }
      &.billed {
        background: $color-primary-light;
        color: $color-primary;
      }
      &.paid {
        background: $color-success-light;
        color: $color-success-text;
      }
    }

    .actions {
      display: flex;
      gap: $spacing-sm;
    }

    .btn-action {
      padding: $spacing-xs $spacing-sm;
      border: $border-width-thin solid $color-border;
      border-radius: $border-radius-sm;
      background: $color-white;
      color: $color-text-secondary;
      font-size: $font-size-sm;
      cursor: pointer;
      text-decoration: none;
      transition: $transition-all;

      &:hover {
        background: $color-gray-50;
        color: $color-primary;
        border-color: $color-primary;
      }
    }

    .btn-action-danger {
      &:hover {
        background: $color-danger-lighter;
        color: $color-danger;
        border-color: $color-danger;
      }
    }

    .modal-overlay { @include modal-overlay; }
    .modal-content {
      @include modal-content;

      p { margin: $spacing-base 0 $spacing-xl 0; color: $color-text-secondary; }
    }
    .modal-actions {
      display: flex;
      gap: $spacing-sm;
      justify-content: flex-end;
    }

    .loading-state {
      text-align: center;
      padding: $spacing-3xl;

      .loading-spinner { @include spinner-base; margin: 0 auto $spacing-base; }
      p { color: $color-text-muted; }
    }

    .empty-state {
      text-align: center;
      padding: $spacing-4xl $spacing-xl;
      background: $color-white;
      border-radius: $card-border-radius;
      box-shadow: $card-shadow;

      h3 { color: $color-text-primary; margin-bottom: $spacing-base; }
      p { color: $color-text-muted; margin-bottom: $spacing-xl; }
    }

    @include tablet {
      .page-header { flex-direction: column; gap: $spacing-base; align-items: flex-start; }
      .summary-entries { border-right: none; padding-right: 0; }
      .data-table { font-size: $font-size-sm; }
    }

    // A narrow page (a phone, or a tablet held upright). Side by side, three six-figure amounts need
    // a page about 560 px wide; the tablet token is the nearest breakpoint above that.
    @container time-entries (max-width: #{$breakpoint-tablet}) {
      // Filters in two rows of two (From and To, then Customer and Status), not four rows of one.
      // A column is never narrower than 150 px, where a date still shows its year in full; below
      // that the filters fall back to one column. A column is never narrower than half the row,
      // so there are never more than two columns.
      // The inputs keep $input-font-size (16 px): iPhone Safari zooms the page into any smaller input.
      .filters {
        padding: $spacing-md;
        margin-bottom: $spacing-lg;
      }

      .filter-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(max(150px, calc((100% - #{$spacing-md}) / 2)), 1fr));
        gap: $spacing-sm $spacing-md;
      }

      .filter-group {
        min-width: 0;

        // Less padding at the sides only: the height stays a comfortable size to tap.
        .form-control { padding: $input-padding-y $spacing-sm; }
      }

      // Turn the summary grid on its side: Total, Billed / Paid and Unbilled become rows,
      // and Hours and Amount become columns, so three amounts never have to fit side by side.
      .summary-bar { padding: $spacing-md; }

      .summary-entries {
        border-right: none;
        padding-right: 0;
        flex-direction: row;
        align-items: baseline;
        gap: $spacing-sm;
        flex-basis: 100%;
      }

      .summary-table {
        display: grid;
        grid-template-columns: auto auto auto;
        justify-content: start;
        align-items: baseline;
        column-gap: $spacing-lg;

        thead, tbody, tr { display: contents; }
        th, td { padding: $spacing-xs 0; }

        .col-label    { grid-row: 1; }
        .col-total    { grid-row: 2; }
        .col-billed   { grid-row: 3; }
        .col-unbilled { grid-row: 4; }
        .row-head     > * { grid-column: 1; text-align: left; }
        .row-hours    > * { grid-column: 2; }
        .row-amount   > * { grid-column: 3; }
        th[scope='row'] { text-align: right; }
      }

      .data-table {
        th, td { padding: $spacing-sm; }
      }
    }
  `]
})
export class TimeEntryListComponent implements OnInit {
  private timeEntryService = inject(TimeEntryService);
  private customerService = inject(CustomerService);
  private projectService = inject(ProjectService);
  private destroyRef = inject(DestroyRef);

  entries: TimeEntry[] = [];
  filteredEntries: TimeEntry[] = [];
  customers: Customer[] = [];
  private customerMap = new Map<string, string>();
  private projectMap = new Map<string, string>();
  private customerRates = new Map<string, number>();
  private projectRates = new Map<string, number>();

  dateFrom = '';
  dateTo = '';
  customerFilter = '';
  statusFilter = '';
  loading = true;
  entryToDelete: TimeEntry | null = null;

  sortColumn = 'date';
  sortDirection: 'asc' | 'desc' = 'desc';

  // "Billed" covers both billed and paid entries: a paid entry was billed first.
  totalHours = 0;
  billedHours = 0;
  unbilledHours = 0;
  totalAmount = 0;
  billedAmount = 0;
  unbilledAmount = 0;
  entriesWithoutRate = 0;
  // The amount needs both lists of rates. Until they arrive, the panel shows "…", not a false $0.00.
  private customersLoaded = false;
  private projectsLoaded = false;

  get ratesLoaded(): boolean {
    return this.customersLoaded && this.projectsLoaded;
  }

  ngOnInit(): void {
    this.customerService.getCustomers().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(customers => {
      this.customers = customers;
      this.customerMap.clear();
      this.customerRates.clear();
      customers.forEach(c => {
        this.customerMap.set(c.id, c.companyName);
        this.customerRates.set(c.id, c.hourlyRate || 0);
      });
      this.customersLoaded = true;
      this.filterEntries();
    });

    this.projectService.getProjects().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(projects => {
      this.projectMap.clear();
      this.projectRates.clear();
      projects.forEach(p => {
        this.projectMap.set(p.id, p.projectName);
        this.projectRates.set(p.id, p.hourlyRate || 0);
      });
      this.projectsLoaded = true;
      this.filterEntries();
    });

    this.timeEntryService.getTimeEntries().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(entries => {
      this.entries = entries;
      this.filterEntries();
      this.loading = false;
    });
  }

  getCustomerName(customerId: string): string {
    return this.customerMap.get(customerId) || customerId;
  }

  getProjectName(projectId: string): string {
    return this.projectMap.get(projectId) || projectId;
  }

  readonly formatDate = formatDate;
  readonly formatTime = formatTime;

  filterEntries(): void {
    let result = this.entries;

    if (this.dateFrom) {
      result = result.filter(e => e.date >= this.dateFrom);
    }

    if (this.dateTo) {
      result = result.filter(e => e.date <= this.dateTo);
    }

    if (this.customerFilter) {
      result = result.filter(e => e.customerId === this.customerFilter);
    }

    if (this.statusFilter) {
      result = result.filter(e => e.status === this.statusFilter);
    }

    this.filteredEntries = this.sortEntries(result);

    const unbilled = result.filter(e => e.status === 'unbilled');
    const billed = result.filter(e => e.status !== 'unbilled');
    this.unbilledHours = this.sumHours(unbilled);
    this.billedHours = this.sumHours(billed);
    this.totalHours = this.round2(this.unbilledHours + this.billedHours);

    // Same rule as the invoice: the project rate, else the customer rate, else $0.
    // Each entry is rounded to the cent, as on the invoice, so the two totals match.
    // Each total is the sum of its columns, so billed + unbilled always equals the total shown.
    const unbilledAmounts = unbilled.map(e => this.entryAmount(e));
    const billedAmounts = billed.map(e => this.entryAmount(e));
    this.unbilledAmount = this.round2(unbilledAmounts.reduce((sum, a) => sum + a.amount, 0));
    this.billedAmount = this.round2(billedAmounts.reduce((sum, a) => sum + a.amount, 0));
    this.totalAmount = this.round2(this.unbilledAmount + this.billedAmount);
    this.entriesWithoutRate = [...unbilledAmounts, ...billedAmounts].filter(a => a.rate === 0).length;
  }

  private sumHours(entries: TimeEntry[]): number {
    return this.round2(entries.reduce((sum, e) => sum + e.durationHours, 0));
  }

  private round2(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private entryAmount(entry: TimeEntry): { rate: number; amount: number } {
    const rate = this.projectRates.get(entry.projectId) || this.customerRates.get(entry.customerId) || 0;
    const hours = Math.round(entry.durationHours * 100) / 100;
    return { rate, amount: Math.round(hours * rate * 100) / 100 };
  }

  sortBy(column: string): void {
    if (this.sortColumn === column) {
      this.sortDirection = this.sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortColumn = column;
      this.sortDirection = 'desc';
    }
    this.filteredEntries = this.sortEntries(this.filteredEntries);
  }

  getSortIcon(column: string): string {
    if (this.sortColumn !== column) return '↕';
    return this.sortDirection === 'asc' ? '↑' : '↓';
  }

  private sortEntries(entries: TimeEntry[]): TimeEntry[] {
    return [...entries].sort((a, b) => {
      let valA: string | number;
      let valB: string | number;

      switch (this.sortColumn) {
        case 'date':
          valA = a.date + (a.startTime ?? '');
          valB = b.date + (b.startTime ?? '');
          break;
        case 'startTime':
          valA = a.startTime ?? '';
          valB = b.startTime ?? '';
          break;
        case 'durationHours':
          valA = a.durationHours;
          valB = b.durationHours;
          break;
        case 'customer':
          valA = this.getCustomerName(a.customerId).toLowerCase();
          valB = this.getCustomerName(b.customerId).toLowerCase();
          break;
        case 'project':
          valA = this.getProjectName(a.projectId).toLowerCase();
          valB = this.getProjectName(b.projectId).toLowerCase();
          break;
        case 'status':
          valA = a.status;
          valB = b.status;
          break;
        default:
          return 0;
      }

      if (valA < valB) return this.sortDirection === 'asc' ? -1 : 1;
      if (valA > valB) return this.sortDirection === 'asc' ? 1 : -1;
      return 0;
    });
  }

  confirmDelete(entry: TimeEntry): void {
    this.entryToDelete = entry;
  }

  async deleteEntry(): Promise<void> {
    if (!this.entryToDelete) return;
    await this.timeEntryService.deleteTimeEntry(this.entryToDelete.id);
    this.entryToDelete = null;
  }
}

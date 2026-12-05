import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { TimeEntryListComponent } from './time-entry-list.component';
import {
  EmulatorApp, clearEmulators, createEmulatorApp, provideEmulator, seedDocument, signInAs, waitFor
} from '../../../testing/emulator-testing';

// The summary panel must agree with the invoice: the project rate, else the customer rate,
// else $0, with each entry rounded to the cent.
describe('TimeEntryListComponent summary panel', () => {
  let emulator: EmulatorApp;
  let fixture: ComponentFixture<TimeEntryListComponent> | undefined;

  const entry = (over: Record<string, unknown>) => ({
    date: '2026-11-02', startTime: '09:00', endTime: '10:00', customerId: 'c-a', projectId: 'p-a1',
    durationHours: 1, status: 'unbilled', ...over,
  });

  async function open() {
    await TestBed.configureTestingModule({
      imports: [TimeEntryListComponent],
      providers: [provideRouter([]), ...provideEmulator(emulator)],
    }).compileComponents();
    fixture = TestBed.createComponent(TimeEntryListComponent);
    fixture.detectChanges();
    return fixture;
  }

  function panel(view: ComponentFixture<TimeEntryListComponent>): Record<string, string> {
    const result: Record<string, string> = {};
    view.nativeElement.querySelectorAll('.summary-bar [data-summary]').forEach((cell: HTMLElement) => {
      // Read what a sighted user sees: leave out text that only screen readers get.
      const visible = cell.cloneNode(true) as HTMLElement;
      visible.querySelectorAll('.sr-only').forEach(hidden => hidden.remove());
      result[cell.dataset['summary']!] = visible.textContent!.trim();
    });
    return result;
  }

  // Change a filter the way a user does, through the box on the page, so the test also
  // proves that each box tells the page to filter again.
  function setFilter(view: ComponentFixture<TimeEntryListComponent>, label: string, value: string): void {
    const group = Array.from(view.nativeElement.querySelectorAll('.filter-group') as NodeListOf<HTMLElement>)
      .find(g => g.querySelector('.filter-label')!.textContent!.trim() === label)!;
    const control = group.querySelector('input, select') as HTMLInputElement | HTMLSelectElement;
    control.value = value;
    control.dispatchEvent(new Event(control.tagName === 'SELECT' ? 'change' : 'input'));
    view.detectChanges();
  }

  beforeEach(async () => {
    await clearEmulators();
    emulator = createEmulatorApp();
    await signInAs(emulator, 'admin');
    await seedDocument('customers/c-a', { customerId: 'CUST-001', companyName: 'Customer A', hourlyRate: 100, isActive: true });
    await seedDocument('customers/c-b', { customerId: 'CUST-002', companyName: 'Customer B', isActive: true });
    await seedDocument('projects/p-a1', { projectId: 'PROJ-001', customerId: 'c-a', projectName: 'Uses customer rate', status: 'active' });
    await seedDocument('projects/p-a2', { projectId: 'PROJ-002', customerId: 'c-a', projectName: 'Own rate', hourlyRate: 150, status: 'active' });
    await seedDocument('projects/p-a3', { projectId: 'PROJ-004', customerId: 'c-a', projectName: 'Low rate', hourlyRate: 10, status: 'active' });
    await seedDocument('projects/p-b1', { projectId: 'PROJ-003', customerId: 'c-b', projectName: 'No rate anywhere', status: 'active' });
  });

  afterEach(async () => {
    fixture?.destroy();
    fixture = undefined;
    await emulator.dispose();
  });

  it('shows total, billed and unbilled hours and amounts, and counts paid entries as billed', async () => {
    await seedDocument('timeEntries/e1', entry({ durationHours: 2 }));                                  // unbilled, customer rate: 2 x 100 = 200
    await seedDocument('timeEntries/e2', entry({ projectId: 'p-a2', durationHours: 1.5 }));             // unbilled, project rate: 1.5 x 150 = 225
    await seedDocument('timeEntries/e3', entry({ status: 'billed', durationHours: 4 }));                // billed: 4 x 100 = 400
    await seedDocument('timeEntries/e4', entry({ customerId: 'c-b', projectId: 'p-b1', durationHours: 1 })); // unbilled, no rate: $0
    await seedDocument('timeEntries/e5', entry({ status: 'paid', projectId: 'p-a2', durationHours: 2 })); // paid counts as billed: 2 x 150 = 300

    const view = await open();
    await waitFor(() => view.componentInstance.ratesLoaded && view.componentInstance.totalAmount === 1125);
    view.detectChanges();

    expect(panel(view)).toEqual({
      'entries': '5',
      'hours-total': '10.5',
      'hours-billed': '6',
      'hours-unbilled': '4.5',
      'amount-total': '$1,125.00',
      'amount-billed': '$700.00',
      'amount-unbilled': '$425.00',
    });
    expect(view.nativeElement.querySelector('.no-rate-note').textContent).toContain('1 entry has no hourly rate');
  });

  it("reminds the reader that the amounts use today's rates, not the invoiced amounts", async () => {
    await seedDocument('timeEntries/e1', entry({ status: 'billed' }));

    const view = await open();
    await waitFor(() => view.componentInstance.ratesLoaded && view.componentInstance.filteredEntries.length === 1);
    view.detectChanges();

    const note = view.nativeElement.querySelector('.summary-bar .rates-note');
    expect(note).not.toBeNull();
    expect(note.textContent).toContain("today's hourly rates");
    expect(note.textContent).toContain('may differ from its invoice');
  });

  it('counts billed entries with no hourly rate in the note', async () => {
    await seedDocument('timeEntries/e1', entry({ status: 'billed', customerId: 'c-b', projectId: 'p-b1' }));
    await seedDocument('timeEntries/e2', entry({ status: 'paid', customerId: 'c-b', projectId: 'p-b1' }));

    const view = await open();
    await waitFor(() => view.componentInstance.ratesLoaded && view.componentInstance.filteredEntries.length === 2);
    view.detectChanges();

    expect(panel(view)['amount-billed']).toBe('$0.00');
    expect(view.nativeElement.querySelector('.no-rate-note').textContent).toContain('2 entries have no hourly rate');
  });

  it('follows the status filter: showing only billed entries leaves nothing unbilled', async () => {
    await seedDocument('timeEntries/e1', entry({ durationHours: 2 }));
    await seedDocument('timeEntries/e2', entry({ status: 'billed', durationHours: 3 }));

    const view = await open();
    const page = view.componentInstance;
    await waitFor(() => page.ratesLoaded && page.filteredEntries.length === 2);

    view.detectChanges();
    setFilter(view, 'Status', 'billed');

    expect(panel(view)).toEqual({
      'entries': '1',
      'hours-total': '3',
      'hours-billed': '3',
      'hours-unbilled': '0',
      'amount-total': '$300.00',
      'amount-billed': '$300.00',
      'amount-unbilled': '$0.00',
    });
  });

  it('follows the date and customer filters for every value in the panel', async () => {
    await seedDocument('timeEntries/in1', entry({ date: '2026-11-10', durationHours: 2 }));                     // in: unbilled 2 x 100 = 200
    await seedDocument('timeEntries/in2', entry({ date: '2026-11-12', status: 'paid', durationHours: 1 }));     // in: billed 1 x 100 = 100
    await seedDocument('timeEntries/early', entry({ date: '2026-10-31', durationHours: 5 }));                   // before the From date
    await seedDocument('timeEntries/late', entry({ date: '2026-11-21', status: 'billed', durationHours: 7 }));  // after the To date
    await seedDocument('timeEntries/other', entry({ date: '2026-11-11', customerId: 'c-b', projectId: 'p-b1', durationHours: 3 })); // other customer, no rate

    const view = await open();
    const page = view.componentInstance;
    await waitFor(() => page.ratesLoaded && page.filteredEntries.length === 5);

    view.detectChanges();

    setFilter(view, 'From', '2026-11-01');
    expect(panel(view)['entries']).toBe('4');
    expect(panel(view)['hours-total']).toBe('13');

    setFilter(view, 'To', '2026-11-20');
    expect(panel(view)['entries']).toBe('3');
    expect(panel(view)['hours-total']).toBe('6');

    setFilter(view, 'Customer', 'c-a');
    expect(panel(view)).toEqual({
      'entries': '2',
      'hours-total': '3',
      'hours-billed': '1',
      'hours-unbilled': '2',
      'amount-total': '$300.00',
      'amount-billed': '$100.00',
      'amount-unbilled': '$200.00',
    });
    // The entry with no rate belongs to the other customer, so it is filtered out of the note too.
    expect(view.nativeElement.querySelector('.no-rate-note')).toBeNull();
  });

  it('shows "…" for every amount and no rate note while the rates are still loading, then the amounts', async () => {
    await seedDocument('timeEntries/e1', entry({ durationHours: 2 }));

    const view = await open();
    const page = view.componentInstance;
    await waitFor(() => page.ratesLoaded && page.filteredEntries.length === 1);

    // Put the page back in the state where the entries have arrived and the projects have not.
    (page as any).projectsLoaded = false;
    page.filterEntries();
    view.detectChanges();
    expect(panel(view)['amount-total']).toBe('…');
    expect(panel(view)['amount-billed']).toBe('…');
    expect(panel(view)['amount-unbilled']).toBe('…');
    expect(view.nativeElement.querySelector('[data-summary="amount-total"] .sr-only').textContent).toBe('Loading');
    expect(view.nativeElement.querySelector('.no-rate-note')).toBeNull();

    (page as any).projectsLoaded = true;
    view.detectChanges();
    expect(panel(view)['amount-unbilled']).toBe('$200.00');
    expect(panel(view)['amount-total']).toBe('$200.00');
  });

  it('works the amounts out again when a rate changes while the page is open', async () => {
    await seedDocument('timeEntries/e1', entry({ projectId: 'p-a2', durationHours: 2 }));              // 2 x 150 = 300
    await seedDocument('timeEntries/e2', entry({ status: 'billed', durationHours: 1 }));               // 1 x 100 = 100

    const view = await open();
    const page = view.componentInstance;
    await waitFor(() => page.ratesLoaded && page.totalAmount === 400);

    await seedDocument('projects/p-a2', { projectId: 'PROJ-002', customerId: 'c-a', projectName: 'Own rate', hourlyRate: 200, status: 'active' });
    await waitFor(() => page.unbilledAmount === 400);
    await seedDocument('customers/c-a', { customerId: 'CUST-001', companyName: 'Customer A', hourlyRate: 120, isActive: true });
    await waitFor(() => page.billedAmount === 120);
    view.detectChanges();

    expect(panel(view)['amount-unbilled']).toBe('$400.00');
    expect(panel(view)['amount-billed']).toBe('$120.00');
    expect(panel(view)['amount-total']).toBe('$520.00');
  });

  // 343 px is what a 375 px phone leaves the page after its margins; 504 px is an iPad held upright.
  for (const width of [343, 504]) {
    it(`fits a ${width} px page: the summary turns on its side and only the entries table scrolls sideways`, async () => {
      // Six-figure amounts: 1200.25 x 150 = $180,037.50 and 800.5 x 150 = $120,075.00.
      await seedDocument('timeEntries/e1', entry({ durationHours: 1200.25, projectId: 'p-a2', description: 'A long description that makes the table wide' }));
      await seedDocument('timeEntries/e2', entry({ status: 'paid', durationHours: 800.5, projectId: 'p-a2' }));

      const view = await open();
      const page = view.componentInstance;
      await waitFor(() => page.ratesLoaded && page.filteredEntries.length === 2);

      // The page follows the width it is given (a container query), not the window.
      const host = view.nativeElement as HTMLElement;
      host.style.display = 'block';
      host.style.width = `${width}px`;
      view.detectChanges();

      expect(host.scrollWidth).toBeLessThanOrEqual(host.clientWidth);

      const bar = host.querySelector('.summary-bar')!.getBoundingClientRect();
      host.querySelectorAll('.summary-bar [data-summary]').forEach(cell => {
        expect(cell.getBoundingClientRect().right).withContext(cell.getAttribute('data-summary')!).toBeLessThanOrEqual(bar.right);
      });

      // On its side: a row each for Total, Billed / Paid and Unbilled, with the label on the left,
      // then the hours, then the amount. No cell may sit on top of another.
      const rect = (selector: string) => host.querySelector(selector)!.getBoundingClientRect();
      const rows: [string, string][] = [['.col-total', 'total'], ['.col-billed', 'billed'], ['.col-unbilled', 'unbilled']];
      let previousTop = -Infinity;
      for (const [labelClass, name] of rows) {
        const label = rect(`.summary-table thead ${labelClass}`);
        const hours = rect(`[data-summary="hours-${name}"]`);
        const amount = rect(`[data-summary="amount-${name}"]`);
        expect(hours.top).withContext(name).toBeGreaterThan(previousTop);
        expect(Math.abs(label.bottom - hours.bottom)).withContext(`${name} label on the hours row`).toBeLessThan(4);
        expect(Math.abs(amount.top - hours.top)).withContext(`${name} amount on the hours row`).toBeLessThan(1);
        expect(label.right).withContext(`${name} label left of the hours`).toBeLessThanOrEqual(hours.left);
        expect(hours.right).withContext(`${name} hours left of the amount`).toBeLessThanOrEqual(amount.left);
        previousTop = hours.top;
      }

      // The entries table is wider than the page, so it scrolls inside its own box,
      // which a keyboard user can reach.
      const scroller = host.querySelector('.table-scroll') as HTMLElement;
      expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
      expect(scroller.tabIndex).toBe(0);
      expect(scroller.getAttribute('aria-label')).toBe('Time entries');
    });
  }

  // On a narrow page the four filters sit in two rows of two, which saves space on a phone.
  // On a page too narrow for two date boxes side by side (260 px, a narrow window with the
  // sidebar showing), they sit in one column. On a wide page they sit in one row.
  type FilterLayout = 'one column' | 'two rows of two' | 'one row';
  const filterCases: [number, FilterLayout][] = [[260, 'one column'], [343, 'two rows of two'], [504, 'two rows of two'], [1000, 'one row']];
  for (const [width, layout] of filterCases) {
    it(`shows the filters in ${layout} on a ${width} px page`, async () => {
      const view = await open();
      await waitFor(() => !view.componentInstance.loading);
      const host = view.nativeElement as HTMLElement;
      host.style.display = 'block';
      host.style.width = `${width}px`;
      view.detectChanges();

      const card = host.querySelector('.filters')!.getBoundingClientRect();
      const box = (label: string) => {
        const group = Array.from(host.querySelectorAll('.filter-group') as NodeListOf<HTMLElement>)
          .find(g => g.querySelector('.filter-label')!.textContent!.trim() === label)!;
        return group.querySelector('input, select')!.getBoundingClientRect();
      };
      const [from, to, customer, status] = ['From', 'To', 'Customer', 'Status'].map(box);

      // Every box stays inside the card, and is tall enough to tap (Apple asks for 44 pt).
      [from, to, customer, status].forEach(b => {
        expect(b.right).toBeLessThanOrEqual(card.right);
        expect(b.height).toBeGreaterThanOrEqual(44);
      });

      if (layout === 'one column') {
        // Each box as wide as the card allows, one under the other.
        [to, customer, status].forEach(b => expect(b.left).toBe(from.left));
        expect(to.top).toBeGreaterThanOrEqual(from.bottom);
        expect(customer.top).toBeGreaterThanOrEqual(to.bottom);
        expect(status.top).toBeGreaterThanOrEqual(customer.bottom);
        return;
      }

      // Each pair shares a row, side by side.
      expect(to.top).toBe(from.top);
      expect(from.right).toBeLessThanOrEqual(to.left);
      expect(status.top).toBe(customer.top);
      expect(customer.right).toBeLessThanOrEqual(status.left);

      if (layout === 'two rows of two') {
        expect(customer.top).toBeGreaterThanOrEqual(from.bottom);
        expect(customer.left).toBe(from.left);
        // Wide enough for a date to show its year in full.
        expect(from.width).toBeGreaterThanOrEqual(150);
      } else {
        expect(customer.top).toBe(from.top);
      }
    });
  }

  it('keeps the summary grid in two rows on a wide screen', async () => {
    await seedDocument('timeEntries/e1', entry({ durationHours: 2 }));

    const view = await open();
    await waitFor(() => view.componentInstance.ratesLoaded && view.componentInstance.filteredEntries.length === 1);
    const host = view.nativeElement as HTMLElement;
    host.style.display = 'block';
    host.style.width = '1000px';
    view.detectChanges();

    const top = (name: string) => host.querySelector(`[data-summary="${name}"]`)!.getBoundingClientRect().top;
    expect(top('amount-billed')).toBe(top('amount-total'));
    expect(top('amount-unbilled')).toBe(top('amount-total'));
    expect(top('hours-total')).toBeLessThan(top('amount-total'));
  });

  it('rounds each entry to the cent, as the invoice does', async () => {
    // The invoice rounds the hours to 2 places first: 0.333 hours at $10 is 0.33 x $10 = $3.30,
    // not $3.33. Two such entries: $6.60. Without the rounding the total would be $6.66.
    await seedDocument('timeEntries/e1', entry({ durationHours: 0.333, projectId: 'p-a3' }));
    await seedDocument('timeEntries/e2', entry({ durationHours: 0.333, projectId: 'p-a3' }));

    const view = await open();
    await waitFor(() => view.componentInstance.unbilledAmount === 6.6);
    view.detectChanges();

    expect(panel(view)['amount-unbilled']).toBe('$6.60');
    expect(view.nativeElement.querySelector('.no-rate-note')).toBeNull();
  });
});

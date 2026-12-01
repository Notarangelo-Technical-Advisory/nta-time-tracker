import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { StatusReportDetailComponent } from './status-report-detail.component';
import {
  EmulatorApp, clearEmulators, createEmulatorApp, provideEmulator, readDocument, seedDocument, signInAs, waitFor
} from '../../../testing/emulator-testing';

// The status report page against the emulators, signed in as an admin.
// See "Status Reports — zero-activity sections are orphans" in AGENTS.md.

describe('StatusReportDetailComponent', () => {
  let emulator: EmulatorApp;
  let fixture: ComponentFixture<StatusReportDetailComponent>;
  // The report the page opens; the route stub reads it when the page starts.
  let reportId = 'rpt-1';

  beforeEach(async () => {
    reportId = 'rpt-1';
    await clearEmulators();
    emulator = createEmulatorApp();
    await signInAs(emulator, 'admin');
    await seedDocument('customers/cust-1', { companyName: 'IHRDC', shortName: 'IHRDC', isActive: true });
    await seedDocument('customers/cust-2', { companyName: 'No Short Name Inc', isActive: true });
    await seedDocument('statusReports/rpt-2', {
      reportNumber: 'RPT-2026-001', customerId: 'cust-2', customerName: 'No Short Name Inc',
      periodStart: '2026-09-01', periodEnd: '2026-09-05', timeEntryIds: [], status: 'draft',
      createdAt: new Date(), updatedAt: new Date(),
      sections: [{ projectName: 'GitHub migration', activities: ['Moved 40 repos'], outcomes: ['Actual: Repos moved'] }],
    });
    await seedDocument('statusReports/rpt-1', {
      reportNumber: 'RPT-2026-001', customerId: 'cust-1', customerName: 'IHRDC',
      periodStart: '2026-09-01', periodEnd: '2026-09-05', timeEntryIds: [], status: 'draft',
      createdAt: new Date(), updatedAt: new Date(),
      sections: [
        // An orphan: an old outcome record left behind by a project rename.
        { projectName: 'Old name', activities: [], outcomes: ['Actual: Repos moved'] },
        { projectName: 'GitHub migration', activities: ['Moved 40 repos', 'Set up branch rules'], outcomes: ['Actual: Repos moved'] },
      ],
    });
    await TestBed.configureTestingModule({
      imports: [StatusReportDetailComponent],
      providers: [
        provideRouter([]), ...provideEmulator(emulator),
        { provide: ActivatedRoute, useValue: { snapshot: { get paramMap() { return convertToParamMap({ id: reportId }); } } } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(StatusReportDetailComponent);
    fixture.autoDetectChanges();
    await waitFor(() => fixture.componentInstance.report !== null && fixture.nativeElement.textContent.includes('Moved 40 repos'));
  });

  afterEach(async () => {
    // Close the page first, so its live listeners stop before Firestore does.
    fixture.destroy();
    await emulator.dispose();
  });

  const text = (): string => fixture.nativeElement.textContent;

  it('shows the sections with activities and hides the orphan', () => {
    expect(text()).toContain('GitHub migration');
    expect(text()).not.toContain('Old name');
  });

  it('saves an edit to the section shown, not to the hidden orphan before it', async () => {
    const items = fixture.nativeElement.querySelectorAll('.item-text') as NodeListOf<HTMLElement>;
    const second = Array.from(items).find((el) => el.textContent!.trim() === 'Set up branch rules')!;
    second.click();
    fixture.componentInstance.editValue = 'Set up branch protection rules';

    await fixture.componentInstance.saveEdit(1, 'activity', 1);

    const stored = await readDocument('statusReports/rpt-1');
    expect(stored!['sections'][0]['activities']).toEqual([]);
    expect(stored!['sections'][1]['activities']).toEqual(['Moved 40 repos', 'Set up branch protection rules']);
    expect(fixture.componentInstance.isEditing(1, 'activity', 1)).toBeFalse();
  });

  it('opens the editor on the clicked item with its section\'s true index', () => {
    const items = fixture.nativeElement.querySelectorAll('.item-text') as NodeListOf<HTMLElement>;
    Array.from(items).find((el) => el.textContent!.trim() === 'Moved 40 repos')!.click();
    expect(fixture.componentInstance.isEditing(1, 'activity', 0)).toBeTrue();
  });

  // Word downloads go through an anchor click; record the file name instead of downloading.
  function recordDownloads(): string[] {
    const names: string[] = [];
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });
    return names;
  }

  it('starts the Word file name with the customer short name', async () => {
    await waitFor(() => fixture.componentInstance.customerShortName === 'IHRDC');
    const names = recordDownloads();

    await fixture.componentInstance.downloadDOCX();

    expect(names).toEqual(['IHRDC-RPT-2026-001.docx']);
  });

  it('keeps the plain Word file name when the customer has no short name', async () => {
    fixture.destroy();
    reportId = 'rpt-2';
    fixture = TestBed.createComponent(StatusReportDetailComponent);
    fixture.autoDetectChanges();
    await waitFor(() => fixture.componentInstance.report !== null);
    const names = recordDownloads();

    await fixture.componentInstance.downloadDOCX();

    expect(fixture.componentInstance.customerShortName).toBe('');
    expect(names).toEqual(['RPT-2026-001.docx']);
  });
});

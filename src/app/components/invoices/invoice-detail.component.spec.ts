import { ComponentFixture, TestBed } from '@angular/core/testing';
import { take } from 'rxjs';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { InvoiceDetailComponent } from './invoice-detail.component';
import { InvoiceService } from '../../services/invoice.service';
import {
  EmulatorApp, clearEmulators, createEmulatorApp, provideEmulator, seedDocument, signInAs, waitFor
} from '../../../testing/emulator-testing';

describe('InvoiceDetailComponent', () => {
  let emulator: EmulatorApp;
  let fixture: ComponentFixture<InvoiceDetailComponent> | undefined;
  let savedNames: string[];

  async function open(customer: Record<string, string | boolean>) {
    await seedDocument('customers/cust-1', { companyName: 'Cox Engineering', billablePersonName: 'Pat Smith', isActive: true, ...customer });
    await seedDocument('invoices/inv-1', {
      invoiceNumber: 'INV-2026-014', customerId: 'cust-1', customerName: 'Cox Engineering',
      issueDate: '2026-03-01', dueDate: '2026-03-31', timeEntryIds: [],
      lineItems: [{ projectId: 'p-1', projectName: 'Roadmap', hours: 2, rate: 100, amount: 200, description: '2026-03-01 — Planning' }],
      subtotal: 200, total: 200, status: 'sent', createdAt: new Date(), updatedAt: new Date(),
    });
    await TestBed.configureTestingModule({
      imports: [InvoiceDetailComponent],
      providers: [
        provideRouter([]), ...provideEmulator(emulator),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ id: 'inv-1' }) } } },
      ],
    }).compileComponents();
    // The page keeps its invoice listener open after it closes, which errors when the emulator
    // app shuts down. Read the invoice once in these tests.
    const invoices = TestBed.inject(InvoiceService);
    const getInvoice = invoices.getInvoice.bind(invoices);
    spyOn(invoices, 'getInvoice').and.callFake((id: string) => getInvoice(id).pipe(take(1)));
    fixture = TestBed.createComponent(InvoiceDetailComponent);
    fixture.detectChanges();
    const page = fixture.componentInstance;
    await waitFor(() => !!page.invoice && page.customerAddress !== undefined && (page.customerShortName !== '' || !('shortName' in customer)));
    // Let the customer lookup finish when the customer has no short name.
    await new Promise((resolve) => setTimeout(resolve, 300));
    return page;
  }

  beforeEach(async () => {
    await clearEmulators();
    emulator = createEmulatorApp();
    await signInAs(emulator, 'admin');
    savedNames = [];
    // jsPDF's save() is built per document, so it cannot be spied on. It downloads by sending a
    // click event to an anchor: record the file name instead of writing the file.
    const dispatchEvent = HTMLAnchorElement.prototype.dispatchEvent;
    spyOn(HTMLAnchorElement.prototype, 'dispatchEvent').and.callFake(function (this: HTMLAnchorElement, event: Event) {
      if (event.type !== 'click' || !this.download) return dispatchEvent.call(this, event);
      savedNames.push(this.download);
      return true;
    });
  });

  afterEach(async () => {
    fixture?.destroy();
    fixture = undefined;
    await emulator.dispose();
  });

  it('downloads the invoice PDF with the customer short name in front', async () => {
    const page = await open({ shortName: 'Cox' });
    expect(page.customerShortName).toBe('Cox');

    await page.downloadPDF();
    await waitFor(() => savedNames.length > 0);

    expect(savedNames).toEqual(['Cox-INV-2026-014.pdf']);
  });

  it('downloads the invoice PDF with only the invoice number when the customer has no short name', async () => {
    const page = await open({});

    await page.downloadPDF();
    await waitFor(() => savedNames.length > 0);

    expect(savedNames).toEqual(['INV-2026-014.pdf']);
  });
});

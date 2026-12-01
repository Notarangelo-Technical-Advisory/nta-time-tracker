import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { take } from 'rxjs';
import { CustomerFormComponent } from './customer-form.component';
import { CustomerService } from '../../services/customer.service';
import {
  EmulatorApp, clearEmulators, createEmulatorApp, listDocuments, provideEmulator, seedDocument, signInAs, waitFor
} from '../../../testing/emulator-testing';

@Component({ template: '' })
class CustomersPage {}

// The short name goes into export file names, so it must stay letters and numbers only.
describe('CustomerFormComponent', () => {
  let emulator: EmulatorApp;
  let fixture: ComponentFixture<CustomerFormComponent> | undefined;

  async function open(customerId: string | null) {
    await TestBed.configureTestingModule({
      imports: [CustomerFormComponent],
      providers: [
        provideRouter([{ path: 'customers', component: CustomersPage }]), ...provideEmulator(emulator),
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap(customerId ? { id: customerId } : {}) } } },
      ],
    }).compileComponents();
    // The form keeps its customer listener open after the page closes, which errors
    // when the emulator app shuts down. Read the customer once in these tests.
    const customers = TestBed.inject(CustomerService);
    const getCustomer = customers.getCustomer.bind(customers);
    spyOn(customers, 'getCustomer').and.callFake((id: string) => getCustomer(id).pipe(take(1)));
    fixture = TestBed.createComponent(CustomerFormComponent);
    fixture.detectChanges();
    return fixture;
  }

  const requiredFields = { companyName: 'Grace Presbyterian Church', billablePersonName: 'Pat Smith' };

  beforeEach(async () => {
    await clearEmulators();
    emulator = createEmulatorApp();
    await signInAs(emulator, 'admin');
  });

  afterEach(async () => {
    // Close the page first, so its live listeners stop before Firestore does.
    fixture?.destroy();
    fixture = undefined;
    await emulator.dispose();
  });

  for (const shortName of ['Grace Pres', 'Cox-Eng']) {
    it(`refuses the short name "${shortName}" and saves no customer`, async () => {
      const view = await open(null);
      const page = view.componentInstance;
      page.form.patchValue({ ...requiredFields, shortName });

      expect(page.form.invalid).toBeTrue();
      expect(page.form.get('shortName')!.hasError('pattern')).toBeTrue();
      await page.onSubmit();

      expect(await listDocuments('customers')).toEqual([]);
    });
  }

  it('saves a customer whose short name is letters and numbers', async () => {
    const view = await open(null);
    const page = view.componentInstance;
    page.form.patchValue({ ...requiredFields, shortName: 'GracePres' });

    expect(page.form.valid).toBeTrue();
    await page.onSubmit();

    const [saved] = await listDocuments('customers');
    expect(saved).toEqual(jasmine.objectContaining({ shortName: 'GracePres', companyName: 'Grace Presbyterian Church' }));
  });

  it('shows the saved short name when an existing customer is opened', async () => {
    await seedDocument('customers/c-cox', {
      companyName: 'Cox Engineering', shortName: 'Cox', billablePersonName: 'Pat Smith', isActive: true,
    });
    const view = await open('c-cox');
    const page = view.componentInstance;
    await waitFor(() => page.form.value.shortName === 'Cox');
    view.detectChanges();

    expect((view.nativeElement.querySelector('#shortName') as HTMLInputElement).value).toBe('Cox');
  });
});

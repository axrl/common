import {FormArray, FormControl, FormGroup, Validators} from '@angular/forms';
import {Subject} from 'rxjs';
import {
    ControlsNames,
    liftValidationErrors,
    MakeControlOptions,
    makeForm,
} from './ngx-extended-form-builder';

interface TestOrder {
    total: number;
    state: 'CART' | 'ORDER';
    address: {
        streetId?: number;
        street: string | null;
        home: number | null;
        apartment: number | null;
        entrance: number | null;
        doorphone: number | null;
        floor: number | null;
    };
    dishes: {
        id: string;
        name: string;
        description: string;
        price: number;
    }[];
    selfService: boolean;
}

describe('тесты создания формы функцией makeForm', () => {
    const testObject: TestOrder = {
        total: 1247,
        state: 'CART',
        address: {
            streetId: undefined,
            street: null,
            home: null,
            apartment: null,
            entrance: null,
            doorphone: null,
            floor: null,
        },
        dishes: [
            {
                id: 'uniq10aaa8693-f7dc-58de-823b-9cabed3174a2',
                name: 'Блинчик Фирменный',
                description: '150гр  тигровые креветки, авокадо, соус фирменный ',
                price: 539,
            },
        ],
        selfService: false,
    };

    const expectedForm = makeForm(testObject);

    it(`Для undefined - создан FormControl`, () => {
        const control = expectedForm.controls.address.controls.streetId;
        expect(control instanceof FormControl).toBeTrue();
    });

    it(`Для null - создан FormControl`, () => {
        const control = expectedForm.controls.address.controls.street;
        expect(control instanceof FormControl).toBeTrue();
    });

    it(`Для литерала - создан FormControl<тип литерала>`, () => {
        const control = expectedForm.controls.state;
        expect(control instanceof FormControl).toBeTrue();
    });

    it(`Для boolean - создан FormControl<boolean>`, () => {
        const control = expectedForm.controls.selfService;
        expect(control instanceof FormControl).toBeTrue();
    });

    it(`Для number - создан FormControl<number|null>`, () => {
        const control = expectedForm.controls.total;
        expect(control instanceof FormControl).toBeTrue();
    });

    it(`Для массива - создан FormArray`, () => {
        const control = expectedForm.controls.dishes;
        expect(control instanceof FormArray).toBeTrue();
    });

    it(`Для объекта - создан FormGroup`, () => {
        expect(expectedForm instanceof FormGroup).toBeTrue();
    });

    it('должен игнорировать Observable и функции, не создавая для них контролы', () => {
        const source = {
            name: 'Test',
            stream$: new Subject<string>(),
            callback: () => true,
        };

        const form = makeForm(source);

        expect(form.controls.name instanceof FormControl).toBeTrue();
        expect('stream$' in form.controls).toBeFalse();
        expect('callback' in form.controls).toBeFalse();
    });

    it('должен создавать FormControl (а не пустой FormGroup) для Date, File, Blob и RegExp', () => {
        const now = new Date();
        const file = new File(['content'], 'test.txt', {type: 'text/plain'});
        const form = makeForm({createdAt: now, attachment: file});

        expect(form.controls.createdAt instanceof FormControl).toBeTrue();
        expect(form.controls.createdAt.value).toBe(now);
        expect(form.controls.attachment instanceof FormControl).toBeTrue();
        expect(form.controls.attachment.value).toBe(file);
    });

    it('должен сбрасывать даты-заглушки 0001-01-01 и 1970-01-01 в null', () => {
        const form = makeForm({
            emptyDate1: '0001-01-01T00:00:00',
            emptyDate2: '1970-01-01',
            validDate: '2026-12-13',
        });

        expect(form.controls.emptyDate1.value).toBeNull();
        expect(form.controls.emptyDate2.value).toBeNull();
        expect(form.controls.validDate.value).toBe('2026-12-13');
    });

    it('должен назначать валидаторы и disabled для вложенных групп и элементов массива (Items)', () => {
        interface OrderItem {
            title: string;
            count: number;
        }
        interface Order {
            customer: {name: string};
            items: OrderItem[];
        }

        const options = new Map<ControlsNames<Order>, MakeControlOptions>([
            ['customer.name', {validators: [Validators.required]}],
            ['items', {validators: [Validators.minLength(2)]}],
            ['itemsItems.title', {validators: [Validators.required]}],
            ['itemsItems.count', {disabled: true}],
        ]);

        const form = makeForm<Order>(
            {
                customer: {name: ''},
                items: [{title: '', count: 5}],
            },
            options,
        );

        // Проверка вложенного поля группы
        expect(form.controls.customer.controls.name.hasError('required')).toBeTrue();

        // Проверка валидатора самого FormArray (minLength: 2 при 1 элементе)
        expect(form.controls.items.hasError('minlength')).toBeTrue();

        // Проверка вложенного поля внутри элемента FormArray
        const firstItemGroup = form.controls.items.at(0);
        expect(firstItemGroup.controls.title.hasError('required')).toBeTrue();
        expect(firstItemGroup.controls.count.disabled).toBeTrue();
    });

    it('не должен мутировать переданную Map и массивы валидаторов при повторном использовании', () => {
        const validators = [Validators.required];
        const options = new Map<ControlsNames<{nested: {a: string}}>, MakeControlOptions>([
            ['nested', {validators}],
        ]);

        makeForm({nested: {a: '1'}}, options);
        makeForm({nested: {a: '2'}}, options);

        // В исходном массиве валидаторов не должно накопиться дублей liftErrors
        expect(validators.length).toBe(1);
    });

    it('не должен допускать утечку одноимённых ключей между соседними ветками', () => {
        const options = new Map<
            ControlsNames<{user: {name: string}; company: {name: string}}>,
            MakeControlOptions
        >([['user.name', {validators: [Validators.required]}]]);

        const form = makeForm(
            {
                user: {name: ''},
                company: {name: ''},
            },
            options,
        );

        expect(form.controls.user.controls.name.invalid).toBeTrue();
        expect(form.controls.company.controls.name.valid).toBeTrue();
    });

    it('liftValidationErrors должен рекурсивно поднимать ошибки с любого уровня вложенности', () => {
        const options = new Map<
            ControlsNames<{level1: {level2: {field: string}}}>,
            MakeControlOptions
        >([['level1.level2.field', {validators: [Validators.required]}]]);

        const form = makeForm({level1: {level2: {field: ''}}}, options);
        const allErrors = liftValidationErrors(form);

        expect(allErrors).toEqual({required: true});
    });
});

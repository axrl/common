import type {
    AbstractControl,
    AsyncValidatorFn,
    FormControlOptions,
    ValidationErrors,
    ValidatorFn,
} from '@angular/forms';
import {FormArray, FormControl, FormGroup} from '@angular/forms';
import {Observable} from 'rxjs';

/**
 * Примитивы и встроенные объекты, которые должны превращаться
 * в одиночный FormControl, а не рекурсивно разбираться на FormGroup.
 */
type FormControlValue =
    | string
    | number
    | bigint
    | boolean
    | symbol
    | null
    | undefined
    | Date
    | File
    | Blob
    | RegExp;

/**
 * Вспомогательная утилита типа.
 * Возвращает строковые пути (dot-like paths) ко всем вложенным контролам,
 * группам и массивам, исключая игнорируемые поля (Observable, Function)
 * и не проваливаясь внутрь примитивов / встроенных объектов (Date, File и т.д.).
 */
export type PropertyesKeys<T> = [NonNullable<T>] extends [never]
    ? never
    : [T] extends [FormControlValue]
      ? never
      : [NonNullable<T>] extends [IgnoredValue]
        ? never
        : [NonNullable<T>] extends [Array<infer U>]
          ? PropertyesKeys<U>
          : [NonNullable<T>] extends [object]
            ? {
                  [K in keyof NonNullable<T>]-?: K extends string
                      ? [NonNullable<T>[K]] extends [FormControlValue]
                          ? K
                          : [NonNullable<NonNullable<T>[K]>] extends [IgnoredValue]
                            ? never
                            : [NonNullable<NonNullable<T>[K]>] extends [Array<infer U>]
                              ?
                                    | K
                                    | `${K}Items`
                                    | (`${PropertyesKeys<U>}` extends never
                                          ? never
                                          : `${K}Items.${PropertyesKeys<U>}`)
                              :
                                    | K
                                    | (`${PropertyesKeys<NonNullable<T>[K]>}` extends never
                                          ? never
                                          : `${K}.${PropertyesKeys<NonNullable<T>[K]>}`)
                      : never;
              }[keyof NonNullable<T>]
            : never;

export type ControlsNames<T> = [T] extends [never]
    ? string
    : unknown extends T
      ? string
      : [T] extends [FormControlValue]
        ? 'main'
        : [NonNullable<T>] extends [IgnoredValue]
          ? never
          : [NonNullable<T>] extends [Array<infer U>]
            ?
                  | 'main'
                  | 'mainItems'
                  | (`${PropertyesKeys<U>}` extends never
                        ? never
                        : `mainItems.${PropertyesKeys<U>}`)
            : 'main' | PropertyesKeys<T>;

/**
 * Упрощенная запись для типа объекта FormGroup, образованного из типа T.
 * @deprecated Используй ScanFormType
 */
export type FormGroupType<T> = ScanFormType<T>;

/**
 * Универсальный тип-утилита без дистрибутивности.
 * Для любого типа Т выводит правильный тип создаваемой формы, включая любой уровень вложенности.
 */
type IgnoredValue = Observable<unknown> | ((...args: unknown[]) => unknown);

export type ScanFormControls<T> = {
    -readonly [K in keyof T]: ScanNonAbstractControlsType<T[K]>;
};

type ScanNonAbstractControlsType<T> = [T] extends [Array<infer U>]
    ? FormArray<ScanFormType<U>>
    : [T] extends [IgnoredValue]
      ? never
      : [T] extends [Date | File | Blob | RegExp]
        ? FormControl<T | null>
        : [T] extends [object]
          ? FormGroup<ScanFormControls<T>>
          : [T] extends [boolean | string | number | symbol | bigint | null | undefined]
            ? FormControl<T | null>
            : never;

export type ScanFormType<T> =
    T extends FormArray<infer U>
        ? FormArray<U>
        : T extends FormGroup<ScanFormControls<infer U>>
          ? FormGroup<ScanFormControls<U>>
          : T extends FormControl<infer U>
            ? FormControl<U>
            : ScanNonAbstractControlsType<T>;

export type MakeControlOptions = Omit<FormControlOptions, 'validators' | 'asyncValidators'> & {
    disabled?: boolean;
    validators?: ValidatorFn[];
    asyncValidators?: AsyncValidatorFn[];
};

/**
 * Фабричная функция для создания Angular Reactive Form с сохранением вложенности и строгой типизацией.
 */
export function makeForm<T>(
    source: T,
    options?: Map<ControlsNames<T>, MakeControlOptions>,
): ScanFormType<T> {
    if (CreationHelper.isAbstractControl(source)) {
        return source as ScanFormType<T>;
    }

    if (CreationHelper.isIgnoredValue(source)) {
        return undefined as unknown as ScanFormType<T>;
    }

    if (CreationHelper.isControlPrimitiveOrBuiltin(source)) {
        return CreationHelper.makeControl(
            source,
            options as Map<ControlsNames<typeof source>, MakeControlOptions> | undefined,
        ) as unknown as ScanFormType<T>;
    }

    if (Array.isArray(source)) {
        return CreationHelper.makeArray(
            source,
            options as Map<ControlsNames<unknown[]>, MakeControlOptions> | undefined,
        ) as unknown as ScanFormType<T>;
    }

    return CreationHelper.makeGroup(
        source as Record<string, unknown>,
        'main',
        options as Map<ControlsNames<Record<string, unknown>>, MakeControlOptions> | undefined,
    ) as unknown as ScanFormType<T>;
}

/**
 * Рекурсивно собирает ошибки со всех невалидных дочерних контролов.
 */
export function liftValidationErrors(control: AbstractControl): ValidationErrors | null {
    const allControls =
        control instanceof FormGroup
            ? Object.values(control.controls)
            : control instanceof FormArray
              ? control.controls
              : [];

    const invalidControls = allControls.filter(item => item.status === 'INVALID');

    if (invalidControls.length === 0) {
        return null;
    }

    const errors = invalidControls.reduce<ValidationErrors>((accumulator, current) => {
        if (current.errors) {
            CreationHelper.addValidationErrors(current.errors, accumulator);
        }

        const innerErrors = liftValidationErrors(current);
        if (innerErrors) {
            CreationHelper.addValidationErrors(innerErrors, accumulator);
        }

        return accumulator;
    }, {});

    return Object.keys(errors).length === 0 ? null : errors;
}

class CreationHelper {
    static isAbstractControl(value: unknown): value is AbstractControl {
        return (
            value instanceof FormControl || value instanceof FormGroup || value instanceof FormArray
        );
    }

    static isIgnoredValue(value: unknown): value is IgnoredValue {
        return value instanceof Observable || typeof value === 'function';
    }

    static isControlPrimitiveOrBuiltin(value: unknown): value is FormControlValue {
        return (
            value === null ||
            value === undefined ||
            typeof value !== 'object' ||
            value instanceof Date ||
            value instanceof File ||
            value instanceof Blob ||
            value instanceof RegExp
        );
    }

    static makeControl<T>(
        source: T,
        options?: Map<ControlsNames<T>, MakeControlOptions>,
    ): FormControl<T | null> {
        if (source instanceof FormControl) {
            return source;
        }

        const controlOptions = CreationHelper.getOptionsWithoutMutation(
            'main' as ControlsNames<T>,
            options,
            false,
        );

        const normalizedValue =
            typeof source === 'string' &&
            (source.includes('0001-01-01') || source.includes('1970-01-01'))
                ? null
                : source;

        const result = new FormControl<T | null>(normalizedValue, {
            validators: controlOptions?.validators,
            asyncValidators: controlOptions?.asyncValidators,
            updateOn: controlOptions?.updateOn,
            nonNullable: controlOptions?.nonNullable,
        });

        if (controlOptions?.disabled) {
            result.disable({emitEvent: false});
        }

        return result;
    }

    static makeGroup<T extends Record<string, unknown>>(
        source: T | ScanFormType<T>,
        internalKey: ControlsNames<T>,
        options?: Map<ControlsNames<T>, MakeControlOptions>,
    ): ScanFormType<T> {
        if (source instanceof FormGroup) {
            return source as ScanFormType<T>;
        }

        const controlOptions = CreationHelper.getOptionsWithoutMutation(internalKey, options, true);

        const group = new FormGroup<Record<string, AbstractControl>>(
            {},
            {
                validators: controlOptions?.validators,
                asyncValidators: controlOptions?.asyncValidators,
                updateOn: controlOptions?.updateOn,
            },
        );

        for (const [key, value] of Object.entries(source)) {
            if (CreationHelper.isIgnoredValue(value)) {
                continue;
            }

            if (CreationHelper.isAbstractControl(value)) {
                group.addControl(key, value);
                continue;
            }

            // Внутри makeGroup:
            const childMap = CreationHelper.makeNewMainMap(key as ControlsNames<T>, options);
            const childControl = makeForm(value, childMap);

            if (childControl) {
                group.addControl(key, childControl);
            }
        }

        if (controlOptions?.disabled) {
            group.disable({emitEvent: false});
        }

        return group as unknown as ScanFormType<T>;
    }

    static makeArray<T extends unknown[], E = T extends Array<infer U> ? U : never>(
        source: E[] | FormArray<ScanFormType<E>>,
        options?: Map<ControlsNames<T>, MakeControlOptions>,
    ): FormArray<ScanFormType<E>> {
        if (source instanceof FormArray) {
            return source;
        }

        const controlOptions = CreationHelper.getOptionsWithoutMutation(
            'main' as ControlsNames<T>,
            options,
            true,
        );

        const itemMap = CreationHelper.makeNewMainMap<T, E>(
            'mainItems' as ControlsNames<T>,
            options,
        );

        const controls = source.map(item => makeForm(item, itemMap));

        const result = new FormArray<ScanFormType<E>>(controls, {
            validators: controlOptions?.validators,
            asyncValidators: controlOptions?.asyncValidators,
            updateOn: controlOptions?.updateOn,
        });

        if (controlOptions?.disabled) {
            result.disable({emitEvent: false});
        }

        return result;
    }

    static addValidationErrors(
        additionErrors: ValidationErrors,
        currentErrors: ValidationErrors,
    ): void {
        Object.assign(currentErrors, additionErrors);
    }

    static liftErrors(control: AbstractControl): ValidationErrors | null {
        if (control instanceof FormControl) {
            return null;
        }

        const allControls =
            control instanceof FormGroup
                ? Object.values(control.controls)
                : control instanceof FormArray
                  ? control.controls
                  : [];

        const invalidControls = allControls.filter(item => item.status === 'INVALID');

        if (invalidControls.length === 0) {
            return null;
        }

        return invalidControls.reduce<ValidationErrors>((accumulator, current) => {
            if (current.errors) {
                CreationHelper.addValidationErrors(current.errors, accumulator);
            }
            return accumulator;
        }, {});
    }

    /**
     * Возвращает копию настроек контрола без мутации исходной Map и её массивов.
     */
    static getOptionsWithoutMutation<T>(
        key: ControlsNames<T>,
        options?: Map<ControlsNames<T>, MakeControlOptions>,
        addLift: boolean = false,
    ): MakeControlOptions | undefined {
        const existing = options?.get(key);

        if (!addLift) {
            return existing ? {...existing} : undefined;
        }

        const baseValidators = existing?.validators ? [...existing.validators] : [];
        baseValidators.push(CreationHelper.liftErrors);

        return {
            ...existing,
            validators: baseValidators,
        };
    }

    /**
     * Извлекает из родительской карты опций только те правила, которые относятся
     * к дочернему узлу `key` (или `mainItems` для элементов массива).
     */
    static makeNewMainMap<I, O = unknown>(
        key: ControlsNames<I>,
        oldMap?: Map<ControlsNames<I>, MakeControlOptions>,
    ): Map<ControlsNames<O>, MakeControlOptions> | undefined {
        if (!oldMap || oldMap.size === 0 || key === 'main') {
            return oldMap as Map<ControlsNames<O>, MakeControlOptions> | undefined;
        }

        const nextMap = new Map<ControlsNames<O>, MakeControlOptions>();
        const keyStr = String(key);
        const keyPrefix = `${keyStr}.`;
        const itemsKey = `${keyStr}Items`;
        const itemsPrefix = `${itemsKey}.`;

        for (const [entryKey, entryValue] of oldMap.entries()) {
            const entryKeyStr = String(entryKey);

            if (entryKeyStr === keyStr) {
                nextMap.set('main' as ControlsNames<O>, entryValue);
            } else if (entryKeyStr === itemsKey) {
                nextMap.set('mainItems' as ControlsNames<O>, entryValue);
            } else if (entryKeyStr.startsWith(keyPrefix)) {
                const stripped = entryKeyStr.slice(keyPrefix.length);
                if (stripped) {
                    nextMap.set(stripped as ControlsNames<O>, entryValue);
                }
            } else if (entryKeyStr.startsWith(itemsPrefix)) {
                const stripped = entryKeyStr.slice(itemsPrefix.length);
                if (stripped) {
                    nextMap.set(`mainItems.${stripped}` as ControlsNames<O>, entryValue);
                }
            }
        }

        return nextMap.size > 0 ? nextMap : undefined;
    }
}

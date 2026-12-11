import * as yup from 'yup';
import {
  formikReimaginedReducer,
  formikReimaginedErrorReducer,
  Message,
} from '../src/reducer';
import { FormikReimaginedErrors, FormikReimaginedState } from '../src/types';
import {
  expectLinearScaling,
  expectWithinBudget,
  reportResults,
} from './perf/measure';

type Reducer<Values> = (
  state: FormikReimaginedState<Values>,
  msg: Message
) => FormikReimaginedState<Values>;

interface WideValues {
  [field: string]: string;
}

interface Row {
  name: string;
  quantity: number;
}

interface ListValues {
  title: string;
  rows: Row[];
}

function createState<Values>(values: Values): FormikReimaginedState<Values> {
  return { initialValues: values, values, errors: new Map(), touched: {} };
}

function createWideState(fieldCount: number) {
  const values: WideValues = {};
  for (let index = 0; index < fieldCount; index += 1) {
    values[`field${index}`] = `value${index}`;
  }
  return createState(values);
}

function createListState(rowCount: number) {
  const rows = Array.from({ length: rowCount }, (_, index) => ({
    name: `row${index}`,
    quantity: index,
  }));
  return createState<ListValues>({ title: 'list', rows });
}

function dispatchAll<Values>(
  reducer: Reducer<Values>,
  initial: FormikReimaginedState<Values>,
  messages: Message[]
) {
  return messages.reduce(reducer, initial);
}

function typeIntoWideForm(fieldCount: number, keystrokes: number): Message[] {
  return Array.from({ length: keystrokes }, (_, index) => ({
    type: 'SET_FIELD_VALUE',
    payload: {
      field: `field${index % fieldCount}`,
      value: `changed${index}`,
    },
  }));
}

function typeIntoTitle(keystrokes: number): Message[] {
  return Array.from({ length: keystrokes }, (_, index) => ({
    type: 'SET_FIELD_VALUE',
    payload: { field: 'title', value: `title${index}` },
  }));
}

function editRows(rowCount: number, operations: number): Message[] {
  const field = 'rows';
  const row = (index: number): Row => ({ name: `new${index}`, quantity: 0 });
  return Array.from({ length: operations }, (_, index): Message => {
    const at = index % rowCount;
    switch (index % 6) {
      case 0:
        return { type: 'PUSH_A', payload: { field, value: row(index) } };
      case 1:
        return {
          type: 'INSERT_A',
          payload: { field, index: at, value: row(index) },
        };
      case 2:
        return {
          type: 'MOVE_A',
          payload: { field, from: at, to: rowCount - at },
        };
      case 3:
        return {
          type: 'SWAP_A',
          payload: { field, indexA: at, indexB: rowCount - at },
        };
      case 4:
        return {
          type: 'REPLACE_A',
          payload: { field, index: at, value: row(index) },
        };
      default:
        return { type: 'REMOVE_A', payload: { field, index: at } };
    }
  });
}

const requireEveryField = (values: WideValues): FormikReimaginedErrors => {
  const errors: FormikReimaginedErrors = new Map();
  for (const field of Object.keys(values)) {
    if (values[field].length === 0) {
      errors.set(field, 'required');
    }
  }
  return errors;
};

describe('reducer performance', () => {
  afterAll(() => reportResults('reducer performance'));

  describe('wide form (1000 string fields)', () => {
    const fieldCount = 1000;
    const keystrokes = 1000;

    it('applies SET_FIELD_VALUE', () => {
      const messages = typeIntoWideForm(fieldCount, keystrokes);
      let state = createWideState(fieldCount);
      expectWithinBudget(
        '1000 x SET_FIELD_VALUE, 1000 fields',
        () => {
          state = dispatchAll(
            formikReimaginedReducer,
            createWideState(fieldCount),
            messages
          );
        },
        2500
      );

      expect(state.values.field0).toBe('changed0');
      expect(state.values.field999).toBe('changed999');
      expect(Object.keys(state.touched)).toHaveLength(fieldCount);
    });

    it('applies SET_FIELD_VALUE with a validate handler over every field', () => {
      const reducer = formikReimaginedErrorReducer<WideValues>(
        undefined,
        requireEveryField
      );
      const messages = typeIntoWideForm(fieldCount, keystrokes).map(
        (msg, index): Message =>
          msg.type === 'SET_FIELD_VALUE' && index % 2 === 0
            ? { ...msg, payload: { ...msg.payload, value: '' } }
            : msg
      );
      let state = createWideState(fieldCount);
      expectWithinBudget(
        '1000 x SET_FIELD_VALUE + validate, 1000 fields',
        () => {
          state = dispatchAll(reducer, createWideState(fieldCount), messages);
        },
        3000
      );

      expect(state.errors.size).toBe(fieldCount / 2);
      expect(state.errors.get('field0')).toBe('required');
      expect(state.errors.has('field1')).toBe(false);
    });

    it('merges large error maps on SET_ERRORS', () => {
      const errors: FormikReimaginedErrors = new Map(
        Array.from(
          { length: fieldCount },
          (_, index) => [`field${index}`, 'invalid'] as [string, string]
        )
      );
      const messages: Message[] = Array.from({ length: 200 }, () => ({
        type: 'SET_ERRORS',
        payload: errors,
      }));
      let state = createWideState(fieldCount);
      expectWithinBudget(
        '200 x SET_ERRORS, 1000 errors',
        () => {
          state = dispatchAll(
            formikReimaginedReducer,
            createWideState(fieldCount),
            messages
          );
        },
        250
      );

      expect(state.errors.size).toBe(fieldCount);
    });

    it('scales linearly with the number of fields', () => {
      expectLinearScaling(
        '200 x SET_FIELD_VALUE',
        (size) => {
          const messages = typeIntoWideForm(size, 200);
          return () =>
            dispatchAll(
              formikReimaginedReducer,
              createWideState(size),
              messages
            );
        },
        500
      );
    });
  });

  describe('field array (1000 rows)', () => {
    const rowCount = 1000;

    it('applies mixed array operations', () => {
      const messages = editRows(rowCount, 600);
      let state = createListState(rowCount);
      expectWithinBudget(
        '600 x PUSH/INSERT/MOVE/SWAP/REPLACE/REMOVE, 1000 rows',
        () => {
          state = dispatchAll(
            formikReimaginedReducer,
            createListState(rowCount),
            messages
          );
        },
        400
      );

      expect(state.values.rows).toHaveLength(rowCount + 100);
      expect(state.touched.rows).toBe(true);
    });

    // Once the array differs from its initial value, every keystroke anywhere
    // in the form re-serialises it to recompute touched.
    it('applies keystrokes to another field after the array changed', () => {
      const edited = formikReimaginedReducer(createListState(rowCount), {
        type: 'PUSH_A',
        payload: { field: 'rows', value: { name: 'extra', quantity: 0 } },
      });
      const messages = typeIntoTitle(1000);
      let state = edited;
      expectWithinBudget(
        '1000 x SET_FIELD_VALUE beside a changed 1000-row array',
        () => {
          state = dispatchAll(formikReimaginedReducer, edited, messages);
        },
        600
      );

      expect(state.values.title).toBe('title999');
      expect(state.touched).toEqual({ title: true, rows: true });
    });

    it('scales linearly with the number of rows', () => {
      expectLinearScaling(
        '300 x array operations',
        (size) => {
          const messages = editRows(size, 300);
          return () =>
            dispatchAll(
              formikReimaginedReducer,
              createListState(size),
              messages
            );
        },
        500
      );
    });
  });

  describe('yup validation schema', () => {
    const schema = yup.object({
      title: yup.string().required(),
      rows: yup.array().of(
        yup.object({
          name: yup.string().required(),
          quantity: yup.number().min(0),
        })
      ),
    }) as unknown as yup.ObjectSchema<ListValues>;

    // The whole schema runs on every message, so this is the slowest path.
    it('validates a 200-row array on every keystroke', () => {
      const reducer = formikReimaginedErrorReducer<ListValues>(
        schema,
        undefined
      );
      const messages: Message[] = typeIntoTitle(50).map((msg, index) =>
        msg.type === 'SET_FIELD_VALUE' && index === 49
          ? { ...msg, payload: { ...msg.payload, value: '' } }
          : msg
      );
      let state = createListState(200);
      expectWithinBudget(
        '50 x SET_FIELD_VALUE + yup schema, 200 rows',
        () => {
          state = dispatchAll(reducer, createListState(200), messages);
        },
        2500
      );

      expect(state.errors).toEqual(
        new Map([['title', 'title is a required field']])
      );
    });

    it('scales linearly with the number of rows', () => {
      const reducer = formikReimaginedErrorReducer<ListValues>(
        schema,
        undefined
      );
      expectLinearScaling(
        '10 x SET_FIELD_VALUE + yup schema',
        (size) => {
          const messages = typeIntoTitle(10);
          return () => dispatchAll(reducer, createListState(size), messages);
        },
        100
      );
    });
  });
});

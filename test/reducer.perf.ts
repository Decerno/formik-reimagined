import * as yup from 'yup';
import {
  formikReimaginedReducer,
  formikReimaginedErrorReducer,
  Message,
} from '../src/reducer';
import { FormikReimaginedErrors, FormikReimaginedState } from '../src/types';

type WideValues = Record<string, string>;
type Row = { name: string; quantity: number };

const FIELD_COUNT = 1000;
const ROW_COUNT = 1000;

function createState<Values>(values: Values): FormikReimaginedState<Values> {
  return { initialValues: values, values, errors: new Map(), touched: {} };
}

function createWideState() {
  const values: WideValues = {};
  for (let index = 0; index < FIELD_COUNT; index += 1) {
    values[`field${index}`] = `value${index}`;
  }
  return createState(values);
}

function createListState(rowCount: number) {
  return createState({
    title: 'list',
    rows: Array.from(
      { length: rowCount },
      (_, index): Row => ({
        name: `row${index}`,
        quantity: index,
      })
    ),
  });
}

function setField(field: string, value: string): Message {
  return { type: 'SET_FIELD_VALUE', payload: { field, value } };
}

function expectWithinBudget<Result>(budgetMs: number, run: () => Result) {
  run();
  const durations: number[] = [];
  function sample() {
    const start = performance.now();
    const result = run();
    durations.push(performance.now() - start);
    return result;
  }

  sample();
  sample();
  const result = sample();
  const medianMs = durations.sort((a, b) => a - b)[1];
  expect(medianMs).toBeLessThan(budgetMs);
  return result;
}

describe('reducer performance', () => {
  it('updates 1,000 fields', () => {
    const initial = createWideState();
    const messages = Array.from({ length: FIELD_COUNT }, (_, index) =>
      setField(`field${index}`, `changed${index}`)
    );
    const state = expectWithinBudget(2500, () =>
      messages.reduce(formikReimaginedReducer<WideValues>, initial)
    );

    expect(state.values.field0).toBe('changed0');
    expect(state.values.field999).toBe('changed999');
    expect(Object.keys(state.touched)).toHaveLength(FIELD_COUNT);
  });

  it('updates 1,000 fields with validation that produces errors', () => {
    const initial = createWideState();
    const reducer = formikReimaginedErrorReducer<WideValues>(
      undefined,
      (values) => {
        const errors: FormikReimaginedErrors = new Map();
        for (const [field, value] of Object.entries(values)) {
          if (value === '') errors.set(field, 'required');
        }
        return errors;
      }
    );
    const messages = Array.from({ length: FIELD_COUNT }, (_, index) =>
      setField(`field${index}`, index % 2 === 0 ? '' : `changed${index}`)
    );
    const state = expectWithinBudget(3000, () =>
      messages.reduce(reducer, initial)
    );

    expect(state.errors.size).toBe(FIELD_COUNT / 2);
    expect(state.errors.get('field0')).toBe('required');
    expect(state.errors.has('field1')).toBe(false);
    expect(state.values.field999).toBe('changed999');
  });

  it('merges large error maps with overlapping fields', () => {
    const initial = createWideState();
    for (let index = 0; index < FIELD_COUNT; index += 1) {
      initial.errors.set(`field${index}`, 'existing');
    }
    const errors: FormikReimaginedErrors = new Map();
    for (let index = FIELD_COUNT / 2; index < FIELD_COUNT * 1.5; index += 1) {
      errors.set(`field${index}`, 'incoming');
    }
    const messages = Array.from(
      { length: 200 },
      (): Message => ({ type: 'SET_ERRORS', payload: errors })
    );
    const state = expectWithinBudget(350, () =>
      messages.reduce(formikReimaginedReducer<WideValues>, initial)
    );

    expect(state.errors.size).toBe(1500);
    expect(state.errors.get('field500')).toBe('existing');
    expect(state.errors.get('field1499')).toBe('incoming');
  });

  it('applies mixed edits to a 1,000-row array', () => {
    const initial = createListState(ROW_COUNT);
    const field = 'rows';
    const edits: Message[] = [
      {
        type: 'PUSH_A',
        payload: { field, value: { name: 'new', quantity: 0 } },
      },
      { type: 'MOVE_A', payload: { field, from: 0, to: ROW_COUNT } },
      {
        type: 'SWAP_A',
        payload: { field, indexA: ROW_COUNT - 1, indexB: ROW_COUNT },
      },
      { type: 'REMOVE_A', payload: { field, index: ROW_COUNT - 1 } },
    ];
    const messages = Array.from({ length: 150 }, () => edits).flat();
    const state = expectWithinBudget(400, () =>
      messages.reduce(formikReimaginedReducer<typeof initial.values>, initial)
    );

    expect(state.values.rows).toHaveLength(ROW_COUNT);
    expect(state.values.rows[0].name).toBe('row150');
    expect(state.values.rows[ROW_COUNT - 1].name).toBe('new');
    expect(state.touched.rows).toBe(true);
  });

  it('updates another field while a 1,000-row array is touched', () => {
    const edited = formikReimaginedReducer(createListState(ROW_COUNT), {
      type: 'PUSH_A',
      payload: { field: 'rows', value: { name: 'extra', quantity: 0 } },
    });
    const messages = Array.from({ length: 1000 }, (_, index) =>
      setField('title', `title${index}`)
    );
    const state = expectWithinBudget(600, () =>
      messages.reduce(formikReimaginedReducer<typeof edited.values>, edited)
    );

    expect(state.values.title).toBe('title999');
    expect(state.values.rows).toBe(edited.values.rows);
    expect(state.touched).toEqual({ title: true, rows: true });
  });

  it('validates a 200-row Yup schema after each update', () => {
    const schema = yup
      .object({
        title: yup.string().required(),
        rows: yup
          .array()
          .of(
            yup
              .object({
                name: yup.string().required(),
                quantity: yup.number().min(0).required(),
              })
              .required()
          )
          .required(),
      })
      .required();
    const reducer = formikReimaginedErrorReducer(schema, undefined);
    const initial = createListState(200);
    const messages = Array.from({ length: 50 }, (_, index) =>
      setField('title', index === 49 ? '' : `title${index}`)
    );
    const state = expectWithinBudget(2500, () =>
      messages.reduce(reducer, initial)
    );

    expect(state.errors).toEqual(
      new Map([['title', 'title is a required field']])
    );
  });
});

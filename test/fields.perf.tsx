import * as React from 'react';
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import {
  Field,
  FastField,
  withFormikReimagined,
  FormikReimagined,
  FieldRenderProps,
} from '../src';
import { expectWithinBudget, measure, reportResults } from './perf/measure';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

interface Values {
  [field: string]: string;
}

const FIELD_COUNT = 300;
const KEYSTROKES = 20;

const fieldNames = Array.from(
  { length: FIELD_COUNT },
  (_, index) => `field${index}`
);
const initialValues: Values = Object.fromEntries(
  fieldNames.map((name) => [name, ''])
);

const Formik: React.ComponentType<any> = withFormikReimagined<
  { initialValues: Values },
  Values
>({
  mapPropsToValues: (props) => props.initialValues,
})(FormikReimagined);

const renderInput = ({ name, value, onChange }: FieldRenderProps<string>) => (
  <input name={name} value={value} onChange={onChange} />
);

function renderForm(root: Root, FieldComponent: typeof Field) {
  act(() => {
    root.render(
      <Formik initialValues={initialValues}>
        {() => (
          <form>
            {fieldNames.map((name) => (
              <FieldComponent key={name} name={name} render={renderInput} />
            ))}
          </form>
        )}
      </Formik>
    );
  });
}

const setInputValue = Object.getOwnPropertyDescriptor(
  HTMLInputElement.prototype,
  'value'
)!.set!;

function typeInto(input: HTMLInputElement, text: string) {
  act(() => {
    setInputValue.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('field rendering performance (300 fields)', () => {
  let node: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    node = document.createElement('div');
    document.body.appendChild(node);
    root = createRoot(node);
  });

  afterEach(() => {
    act(() => root.unmount());
    node.remove();
  });

  afterAll(() => reportResults('field rendering performance'));

  function typeKeystrokes(FieldComponent: typeof Field) {
    renderForm(root, FieldComponent);
    const input = node.querySelector<HTMLInputElement>('[name="field0"]')!;
    return () => {
      for (let index = 1; index <= KEYSTROKES; index += 1) {
        typeInto(input, 'x'.repeat(index));
      }
      expect(input.value).toBe('x'.repeat(KEYSTROKES));
      typeInto(input, '');
    };
  }

  it('mounts the form', () => {
    expectWithinBudget(
      'mount 300 x <Field />',
      () => {
        renderForm(root, Field);
        act(() => root.unmount());
        root = createRoot(node);
      },
      300
    );
  });

  it('types into one <Field />', () => {
    expectWithinBudget(
      `${KEYSTROKES} keystrokes, 300 x <Field />`,
      typeKeystrokes(Field),
      1000
    );
  });

  it('types into one <FastField />', () => {
    expectWithinBudget(
      `${KEYSTROKES} keystrokes, 300 x <FastField />`,
      typeKeystrokes(FastField),
      600
    );
  });

  // Field re-renders every field per keystroke; FastField only the edited one.
  it('makes FastField cheaper than Field per keystroke', () => {
    const field = measure(typeKeystrokes(Field));
    act(() => root.unmount());
    root = createRoot(node);
    const fastField = measure(typeKeystrokes(FastField));

    expect(fastField).toBeLessThan(field);
  });
});

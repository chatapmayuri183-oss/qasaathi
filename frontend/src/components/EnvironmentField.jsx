import { useApp } from '../App.jsx';
import { Field } from './ui.jsx';

/** The environments of the project, so the same place is always written the same way. An older value that is not in the list stays. */
export default function EnvironmentField({ value, defaultValue, ...props }) {
  const { project } = useApp();
  const current = value ?? defaultValue ?? '';
  const names = project.environments?.length ? project.environments : [project.environment];
  const options = [...(current && names.includes(current) ? [] : [current]), ...names].map((n) => ({ value: n, label: n || 'Not set' }));
  return <Field name="environment" label="Environment" options={options} {...(value !== undefined ? { value } : { defaultValue: current })} {...props} />;
}

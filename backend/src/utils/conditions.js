// Server-side mirror of the renderer's conditional-logic evaluation
// (frontend/src/components/FormRenderer.jsx, `questionSteps`). A step with a
// `condition` is hidden when the referenced answer exists and fails the
// rule; an unanswered reference keeps the step visible, exactly like the
// renderer. Keep the two in sync.
//
// `condition.field` names the referenced field by its stable key (a bare id
// from before 0.46 still resolves); answers are keyed by field id, so the
// reference goes through `fieldIdResolver` first.

const { fieldIdResolver } = require('./fieldKeys');
const { flattenFields } = require('./steps');

function isStepVisible(step, answers, resolve = (ref) => ref) {
  if (!step || !step.condition) return true;
  const { field, op } = step.condition;
  if (!field) return true;
  const ans = answers ? answers[resolve(field)] : undefined;
  if (ans === undefined || ans === null) return true;
  const ansStr = String(ans);
  // A condition saved through the API may carry a number (a rating of 5).
  const value = step.condition.value == null ? '' : String(step.condition.value);
  switch (op) {
    case 'equals': return ansStr === value;
    case 'not_equals': return ansStr !== value;
    case 'contains': return ansStr.toLowerCase().includes(value.toLowerCase());
    case 'is_set': return ans !== '' && ans !== false;
    case 'is_not_set': return ans === '' || ans === false || ans === undefined;
    default: return true;
  }
}

// Steps are decided in order, and the answers of a step found hidden no longer
// count for the steps after it: a stale answer left on a step the respondent
// went back and hid must not decide a later step (A hides B, B's old answer
// would otherwise keep C hidden in the browser and make it required here).
function visibleSteps(steps, answers) {
  const resolve = fieldIdResolver(steps);
  const effective = { ...(answers || {}) };
  return (steps || []).filter(step => {
    const visible = isStepVisible(step, effective, resolve);
    if (!visible) for (const f of flattenFields([step])) delete effective[f.id];
    return visible;
  });
}

module.exports = { isStepVisible, visibleSteps };

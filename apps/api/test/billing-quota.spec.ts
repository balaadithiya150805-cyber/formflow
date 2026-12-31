import {
  evaluateFormPublishQuota,
  evaluateSubmissionQuota,
  type ActiveTenantPlan,
} from '../src/billing/quota.helper';

const starterPlan: ActiveTenantPlan = {
  subscriptionId: 'sub-1',
  planId: 'plan-starter',
  planCode: 'starter',
  planName: 'Starter',
  maxForms: 3,
  maxSubmissionsPerMonth: 200,
  maxApprovalLevels: 2,
  customBrandingEnabled: false,
  prioritySupport: false,
};

const enterprisePlan: ActiveTenantPlan = {
  subscriptionId: 'sub-2',
  planId: 'plan-ent',
  planCode: 'enterprise',
  planName: 'Enterprise',
  maxForms: -1,
  maxSubmissionsPerMonth: -1,
  maxApprovalLevels: 5,
  customBrandingEnabled: true,
  prioritySupport: true,
};

describe('Subscription plan quota enforcement', () => {
  it('blocks publishing a new form when active forms reach max_forms', () => {
    const err = evaluateFormPublishQuota(starterPlan, {
      isNewFormCode: true,
      activeFormsCount: 3,
      workflowLevelsCount: 1,
    });
    expect(err).not.toBeNull();
    expect(err).toMatchObject({
      code: 'PLAN_LIMIT_EXCEEDED',
      limitType: 'max_forms',
      current: 3,
      limit: 3,
    });
  });

  it('allows updating an existing form even when active forms equal max_forms', () => {
    const err = evaluateFormPublishQuota(starterPlan, {
      isNewFormCode: false,
      activeFormsCount: 3,
      workflowLevelsCount: 2,
    });
    expect(err).toBeNull();
  });

  it('blocks publishing when workflow levels exceed max_approval_levels', () => {
    const err = evaluateFormPublishQuota(starterPlan, {
      isNewFormCode: false,
      activeFormsCount: 1,
      workflowLevelsCount: 3,
    });
    expect(err).not.toBeNull();
    expect(err).toMatchObject({
      code: 'PLAN_LIMIT_EXCEEDED',
      limitType: 'max_approval_levels',
      current: 3,
      limit: 2,
    });
  });

  it('allows unlimited forms and up to 5 approval levels on Enterprise', () => {
    const err = evaluateFormPublishQuota(enterprisePlan, {
      isNewFormCode: true,
      activeFormsCount: 250,
      workflowLevelsCount: 5,
    });
    expect(err).toBeNull();
  });

  it('blocks monthly submissions when Starter limit is reached', () => {
    const err = evaluateSubmissionQuota(starterPlan, 200);
    expect(err).not.toBeNull();
    expect(err).toMatchObject({
      code: 'PLAN_LIMIT_EXCEEDED',
      limitType: 'max_submissions_per_month',
      current: 200,
      limit: 200,
    });
  });

  it('allows unlimited monthly submissions on Enterprise', () => {
    const err = evaluateSubmissionQuota(enterprisePlan, 99999);
    expect(err).toBeNull();
  });
});

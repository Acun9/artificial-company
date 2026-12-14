CREATE TABLE IF NOT EXISTS ac_company (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(100) NOT NULL
);

ALTER TABLE ac_company ADD COLUMN IF NOT EXISTS manager_desk_count smallint
    NOT NULL DEFAULT 0 CHECK (manager_desk_count BETWEEN 0 AND 2);
ALTER TABLE ac_company ADD COLUMN IF NOT EXISTS guided_setup boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS ac_project (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id bigint NOT NULL REFERENCES ac_company(id),
    name varchar(100) NOT NULL,
    UNIQUE (id, company_id)
);

-- Kept as the import source for offices created before company rosters.
CREATE TABLE IF NOT EXISTS ac_project_agent_role (
    project_id bigint NOT NULL,
    company_id bigint NOT NULL,
    role varchar(16) NOT NULL CHECK (role IN ('manager', 'developer', 'tester')),
    position integer NOT NULL CHECK (position >= 0),
    model varchar(100) NOT NULL,
    PRIMARY KEY (project_id, role, position),
    FOREIGN KEY (project_id, company_id) REFERENCES ac_project(id, company_id)
);

ALTER TABLE ac_project_agent_role ADD COLUMN IF NOT EXISTS agent_name varchar(100);

CREATE TABLE IF NOT EXISTS ac_company_agent_role (
    company_id bigint NOT NULL REFERENCES ac_company(id),
    role varchar(16) NOT NULL CHECK (role IN ('manager', 'developer', 'tester')),
    position integer NOT NULL CHECK (position >= 0),
    sort_order integer NOT NULL DEFAULT 0,
    model varchar(100) NOT NULL,
    agent_name varchar(100),
    active boolean NOT NULL DEFAULT true,
    PRIMARY KEY (company_id, role, position)
);

CREATE TABLE IF NOT EXISTS ac_member (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    name varchar(100) NOT NULL,
    username varchar(254) NOT NULL UNIQUE,
    password_hash text NOT NULL,
    role varchar(16) NOT NULL CHECK (role IN ('owner', 'employee')),
    FOREIGN KEY (project_id, company_id) REFERENCES ac_project(id, company_id),
    UNIQUE (id, project_id, company_id)
);

ALTER TABLE ac_member ADD COLUMN IF NOT EXISTS weekly_candidate boolean NOT NULL DEFAULT true;
ALTER TABLE ac_member ALTER COLUMN username TYPE varchar(254);
ALTER TABLE ac_member ADD COLUMN IF NOT EXISTS default_reviewer_id bigint REFERENCES ac_member(id);

-- Human task ownership stays on the original project. An owner can run agents
-- on each project in the company without duplicating the account.
CREATE UNIQUE INDEX IF NOT EXISTS ac_member_company ON ac_member(id, company_id);
CREATE TABLE IF NOT EXISTS ac_project_membership (
    member_id bigint NOT NULL,
    project_id bigint NOT NULL,
    company_id bigint NOT NULL,
    PRIMARY KEY (member_id, project_id, company_id),
    FOREIGN KEY (member_id, company_id) REFERENCES ac_member(id, company_id),
    FOREIGN KEY (project_id, company_id) REFERENCES ac_project(id, company_id)
);
CREATE TABLE IF NOT EXISTS ac_project_text_reader (
    member_id bigint NOT NULL,
    project_id bigint NOT NULL,
    company_id bigint NOT NULL,
    PRIMARY KEY (member_id, project_id, company_id),
    FOREIGN KEY (member_id, company_id) REFERENCES ac_member(id, company_id) ON DELETE CASCADE,
    FOREIGN KEY (project_id, company_id) REFERENCES ac_project(id, company_id) ON DELETE CASCADE
);
INSERT INTO ac_project_membership(member_id, project_id, company_id)
SELECT m.id, p.id, m.company_id FROM ac_member m JOIN ac_project p ON p.company_id = m.company_id
WHERE m.role = 'owner' OR m.project_id = p.id
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS ac_company_table_seat (
    company_id bigint NOT NULL REFERENCES ac_company(id),
    seat smallint NOT NULL CHECK (seat BETWEEN 1 AND 8),
    kind varchar(8) NOT NULL CHECK (kind IN ('human', 'agent')),
    name varchar(100) NOT NULL,
    member_id bigint REFERENCES ac_member(id),
    agent_role varchar(16),
    agent_position integer,
    agent_project_id bigint,
    PRIMARY KEY (company_id, seat),
    UNIQUE (company_id, member_id),
    UNIQUE (agent_project_id, agent_role, agent_position),
    FOREIGN KEY (agent_project_id, company_id) REFERENCES ac_project(id, company_id)
);

CREATE TABLE IF NOT EXISTS ac_project_agent_job (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    human_caller_id bigint,
    manager_position integer CHECK (manager_position >= 0),
    parent_id bigint,
    previous_id bigint UNIQUE,
    roster_role varchar(16) NOT NULL CHECK (roster_role IN ('manager', 'developer', 'tester')),
    roster_position integer NOT NULL CHECK (roster_position >= 0),
    model varchar(100) NOT NULL,
    name varchar(100) NOT NULL,
    plugin_name varchar(100),
    plugin_icon varchar(200),
    input text NOT NULL,
    deliverable text,
    failure varchar(24),
    status varchar(12) NOT NULL DEFAULT 'queued'
        CHECK (status IN ('queued', 'running', 'waiting', 'succeeded', 'handed_off', 'delivered', 'failed')),
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    started_at timestamptz,
    completed_at timestamptz,
    finished_at timestamptz,
    CHECK ((human_caller_id IS NULL) <> (manager_position IS NULL)),
    CHECK ((deliverable IS NOT NULL) = (status IN ('succeeded', 'handed_off', 'delivered'))),
    CHECK ((failure IS NOT NULL) = (status = 'failed')),
    CHECK ((completed_at IS NOT NULL) = (status IN ('succeeded', 'handed_off', 'delivered', 'failed'))),
    CHECK ((finished_at IS NOT NULL) = (status IN ('handed_off', 'delivered', 'failed'))),
    FOREIGN KEY (project_id, company_id) REFERENCES ac_project(id, company_id),
    FOREIGN KEY (parent_id, project_id, company_id) REFERENCES ac_project_agent_job(id, project_id, company_id),
    FOREIGN KEY (previous_id, project_id, company_id) REFERENCES ac_project_agent_job(id, project_id, company_id),
    UNIQUE (id, project_id, company_id)
);

CREATE INDEX IF NOT EXISTS ac_project_agent_job_scope ON ac_project_agent_job(company_id, project_id, id);
ALTER TABLE ac_project_agent_job
    DROP CONSTRAINT IF EXISTS ac_project_agent_job_human_caller_id_project_id_company_id_fkey,
    DROP CONSTRAINT IF EXISTS ac_job_caller_membership,
    ADD CONSTRAINT ac_job_caller_membership FOREIGN KEY (human_caller_id, project_id, company_id)
        REFERENCES ac_project_membership(member_id, project_id, company_id);
ALTER TABLE ac_company_table_seat ADD COLUMN IF NOT EXISTS client_key uuid;
ALTER TABLE ac_company_table_seat ADD COLUMN IF NOT EXISTS job_id bigint REFERENCES ac_project_agent_job(id);
CREATE UNIQUE INDEX IF NOT EXISTS ac_seat_request ON ac_company_table_seat(company_id, client_key);
-- Older follow-ups can contain repository data even when repository_review is false.
-- Only explicitly classified text jobs and their descendants are shareable.
ALTER TABLE ac_project_agent_job ADD COLUMN IF NOT EXISTS text_job boolean NOT NULL DEFAULT false;

-- Import each company once. Inactive slots keep their identity for old jobs
-- and prevent the next startup from restoring a roster the owner cleared.
-- Match repeated models by occurrence within a project, so two developers
-- using one model in the same office still have two places.
WITH legacy AS (
    SELECT r.*, lower(agent_name) AS normalized_name,
           row_number() OVER (PARTITION BY project_id, role, model, lower(agent_name) ORDER BY position) AS occurrence
    FROM ac_project_agent_role r
    WHERE NOT EXISTS (SELECT 1 FROM ac_company_agent_role c WHERE c.company_id = r.company_id)
), grouped AS (
    SELECT legacy.*, min(project_id) OVER (
        PARTITION BY company_id, role, model, normalized_name, occurrence
    ) AS first_project
    FROM legacy
), mapped AS (
    SELECT grouped.*, (dense_rank() OVER (
        PARTITION BY company_id ORDER BY first_project, role, model, normalized_name, occurrence
    ) - 1)::integer AS slot
    FROM grouped
), imported AS (
    INSERT INTO ac_company_agent_role(company_id, role, position, sort_order, model, agent_name)
    SELECT company_id, role, slot, slot, model, agent_name FROM mapped WHERE project_id = first_project
), seats AS (
    UPDATE ac_company_table_seat s SET agent_position = m.slot, agent_project_id = NULL
    FROM mapped m WHERE s.company_id = m.company_id AND s.agent_project_id = m.project_id
        AND s.agent_role = m.role AND s.agent_position = m.position
)
UPDATE ac_project_agent_job j SET roster_position = m.slot,
    manager_position = COALESCE((SELECT manager.slot FROM mapped manager
        WHERE manager.project_id = j.project_id AND manager.role = 'manager'
        AND manager.position = j.manager_position), j.manager_position)
FROM mapped m WHERE j.company_id = m.company_id AND j.project_id = m.project_id
    AND j.roster_role = m.role AND j.roster_position = m.position AND j.model = m.model;
ALTER TABLE ac_project_agent_job ADD COLUMN IF NOT EXISTS usage_tracked boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS ac_model_call (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    job_id bigint NOT NULL REFERENCES ac_project_agent_job(id),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    elapsed_ms bigint NOT NULL,
    outcome varchar(16) NOT NULL,
    input_tokens bigint,
    cached_tokens bigint,
    output_tokens bigint
);
CREATE INDEX IF NOT EXISTS ac_model_call_job ON ac_model_call(job_id);
ALTER TABLE ac_project_agent_job ADD COLUMN IF NOT EXISTS lease_until timestamptz;
ALTER TABLE ac_project_agent_job ADD COLUMN IF NOT EXISTS repository_review boolean NOT NULL DEFAULT false;
ALTER TABLE ac_project_agent_job ADD COLUMN IF NOT EXISTS review_source text;
ALTER TABLE ac_project_agent_job ADD COLUMN IF NOT EXISTS source_file varchar(512);
CREATE INDEX IF NOT EXISTS ac_project_agent_job_lease ON ac_project_agent_job(lease_until) WHERE lease_until IS NOT NULL;

CREATE TABLE IF NOT EXISTS ac_task (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    title varchar(200) NOT NULL,
    description varchar(4000) NOT NULL,
    assignee_id bigint NOT NULL,
    due_date date NOT NULL,
    status varchar(16) NOT NULL CHECK (status IN ('assigned','submitted','returned','approved')),
    version integer NOT NULL CHECK (version >= 0),
    FOREIGN KEY (assignee_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id),
    UNIQUE (id, project_id, company_id)
);

ALTER TABLE ac_task ADD COLUMN IF NOT EXISTS initial_points integer CHECK (initial_points > 0);
ALTER TABLE ac_task ADD COLUMN IF NOT EXISTS reviewer_id bigint REFERENCES ac_member(id);
ALTER TABLE ac_task ADD COLUMN IF NOT EXISTS score_reason varchar(4000)
    CHECK ((initial_points IS NULL AND score_reason IS NULL)
        OR (initial_points IS NOT NULL AND score_reason IS NOT NULL AND length(trim(score_reason)) > 0));

CREATE INDEX IF NOT EXISTS ac_task_project ON ac_task(company_id, project_id, assignee_id);

CREATE TABLE IF NOT EXISTS ac_office_file_pickup (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    member_id bigint NOT NULL,
    files integer NOT NULL CHECK (files > 0),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (member_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id)
);

ALTER TABLE ac_task ADD COLUMN IF NOT EXISTS file_pickup_id bigint REFERENCES ac_office_file_pickup(id);
ALTER TABLE ac_task ADD COLUMN IF NOT EXISTS file_waiting boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS ac_office_file_pickup_recent ON ac_office_file_pickup(company_id, project_id, recorded_at);

ALTER TABLE ac_task DROP CONSTRAINT IF EXISTS ac_task_status_check,
    ADD CONSTRAINT ac_task_status_check CHECK (status IN ('assigned','working','submitted','returned','approved'));

CREATE TABLE IF NOT EXISTS ac_help_request (
    task_id bigint PRIMARY KEY,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    requester_id bigint NOT NULL,
    summary varchar(1000) NOT NULL,
    FOREIGN KEY (task_id, project_id, company_id) REFERENCES ac_task(id, project_id, company_id),
    FOREIGN KEY (requester_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id),
    UNIQUE (task_id, project_id, company_id)
);

CREATE TABLE IF NOT EXISTS ac_help_offer (
    task_id bigint NOT NULL,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    helper_id bigint NOT NULL,
    note varchar(1000) NOT NULL,
    accepted boolean NOT NULL DEFAULT false,
    PRIMARY KEY (task_id, helper_id),
    FOREIGN KEY (task_id, project_id, company_id) REFERENCES ac_help_request(task_id, project_id, company_id),
    FOREIGN KEY (helper_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id)
);

CREATE TABLE IF NOT EXISTS ac_help_contribution (
    task_id bigint NOT NULL,
    helper_id bigint NOT NULL,
    project_id bigint NOT NULL,
    company_id bigint NOT NULL,
    reviewer_id bigint NOT NULL,
    points integer NOT NULL CHECK (points > 0),
    reason varchar(4000) NOT NULL,
    PRIMARY KEY (task_id, helper_id),
    FOREIGN KEY (task_id, helper_id) REFERENCES ac_help_offer(task_id, helper_id),
    FOREIGN KEY (task_id, project_id, company_id) REFERENCES ac_task(id, project_id, company_id),
    FOREIGN KEY (reviewer_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id)
);

ALTER TABLE ac_help_contribution ADD COLUMN IF NOT EXISTS recorded_at timestamptz;
ALTER TABLE ac_help_contribution ALTER COLUMN recorded_at SET DEFAULT clock_timestamp();

CREATE TABLE IF NOT EXISTS ac_event (
    task_id bigint NOT NULL,
    version integer NOT NULL CHECK (version >= 0),
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    actor_id bigint NOT NULL,
    status varchar(16) NOT NULL CHECK (status IN ('assigned','submitted','returned','approved')),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    note varchar(4000) NOT NULL,
    PRIMARY KEY (task_id, version),
    FOREIGN KEY (task_id, project_id, company_id) REFERENCES ac_task(id, project_id, company_id),
    FOREIGN KEY (actor_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id)
);

ALTER TABLE ac_event DROP CONSTRAINT IF EXISTS ac_event_status_check,
    ADD CONSTRAINT ac_event_status_check CHECK (status IN ('assigned','working','submitted','returned','approved'));

CREATE TABLE IF NOT EXISTS ac_score_event (
    task_id bigint NOT NULL,
    phase smallint NOT NULL CHECK (phase BETWEEN 0 AND 3),
    project_id bigint NOT NULL,
    company_id bigint NOT NULL,
    actor_id bigint NOT NULL,
    reason varchar(4000) NOT NULL,
    points integer CHECK (points IS NULL OR (points > 0 AND phase IN (1, 3))),
    recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (task_id, phase),
    FOREIGN KEY (task_id, project_id, company_id) REFERENCES ac_task(id, project_id, company_id),
    FOREIGN KEY (actor_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id)
);

CREATE TABLE IF NOT EXISTS ac_agent (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    name varchar(100) NOT NULL,
    created_by bigint NOT NULL,
    parent_id bigint,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (id, project_id, company_id),
    FOREIGN KEY (created_by, project_id, company_id) REFERENCES ac_member(id, project_id, company_id),
    FOREIGN KEY (parent_id, project_id, company_id) REFERENCES ac_agent(id, project_id, company_id)
);

CREATE INDEX IF NOT EXISTS ac_agent_scope ON ac_agent(company_id, project_id, id);

CREATE TABLE IF NOT EXISTS ac_agent_request (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    requester_id bigint NOT NULL,
    client_key uuid NOT NULL,
    name varchar(100) NOT NULL,
    status varchar(16) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
    requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (requester_id, client_key),
    FOREIGN KEY (requester_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id)
);

ALTER TABLE ac_agent_request ADD COLUMN IF NOT EXISTS parent_agent_id bigint REFERENCES ac_agent(id);
ALTER TABLE ac_agent_request ADD COLUMN IF NOT EXISTS reviewer_id bigint REFERENCES ac_member(id);
ALTER TABLE ac_agent_request ADD COLUMN IF NOT EXISTS created_agent_id bigint UNIQUE REFERENCES ac_agent(id);
ALTER TABLE ac_agent_request ADD COLUMN IF NOT EXISTS review_reason varchar(1000);

CREATE TABLE IF NOT EXISTS ac_agent_permission (
    employee_id bigint PRIMARY KEY,
    project_id bigint NOT NULL,
    company_id bigint NOT NULL,
    granted_by bigint NOT NULL,
    FOREIGN KEY (employee_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id),
    FOREIGN KEY (granted_by, project_id, company_id) REFERENCES ac_member(id, project_id, company_id)
);

CREATE TABLE IF NOT EXISTS ac_agent_draft (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    task_id bigint NOT NULL,
    task_version integer NOT NULL,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    agent_id bigint NOT NULL,
    requested_by bigint NOT NULL,
    evidence_excerpt text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (task_id, task_version, agent_id),
    FOREIGN KEY (task_id, task_version) REFERENCES ac_event(task_id, version),
    FOREIGN KEY (task_id, project_id, company_id) REFERENCES ac_task(id, project_id, company_id),
    FOREIGN KEY (agent_id, project_id, company_id) REFERENCES ac_agent(id, project_id, company_id),
    FOREIGN KEY (requested_by, project_id, company_id) REFERENCES ac_member(id, project_id, company_id)
);

CREATE TABLE IF NOT EXISTS ac_weekly_trial_term (
    member_id bigint NOT NULL,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    seat smallint NOT NULL CHECK (seat BETWEEN 1 AND 2),
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
    reason varchar(1000) NOT NULL,
    PRIMARY KEY (member_id, starts_at),
    UNIQUE (company_id, project_id, seat, starts_at),
    FOREIGN KEY (member_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id)
);

ALTER TABLE ac_weekly_trial_term ADD COLUMN IF NOT EXISTS earned_points bigint;
ALTER TABLE ac_weekly_trial_term ADD COLUMN IF NOT EXISTS drawn_by_lot boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS ac_weekly_trial_cycle (
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    starts_at timestamptz NOT NULL,
    ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
    score_window_starts_at timestamptz NOT NULL CHECK (starts_at > score_window_starts_at),
    PRIMARY KEY (company_id, project_id, starts_at),
    FOREIGN KEY (project_id, company_id) REFERENCES ac_project(id, company_id)
);

CREATE TABLE IF NOT EXISTS ac_weekly_trial_rank (
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    starts_at timestamptz NOT NULL,
    member_id bigint NOT NULL,
    position integer NOT NULL CHECK (position > 0),
    earned_points bigint NOT NULL CHECK (earned_points >= 0),
    PRIMARY KEY (company_id, project_id, starts_at, member_id),
    UNIQUE (company_id, project_id, starts_at, position),
    FOREIGN KEY (company_id, project_id, starts_at) REFERENCES ac_weekly_trial_cycle(company_id, project_id, starts_at),
    FOREIGN KEY (member_id, project_id, company_id) REFERENCES ac_member(id, project_id, company_id)
);

ALTER TABLE ac_weekly_trial_rank ADD COLUMN IF NOT EXISTS eligible boolean NOT NULL DEFAULT true;

CREATE TABLE IF NOT EXISTS ac_weekly_trial_appearance (
    member_id bigint NOT NULL,
    starts_at timestamptz NOT NULL,
    preset varchar(16) NOT NULL CHECK (preset IN ('classic', 'garden', 'evening')),
    published_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (member_id, starts_at),
    FOREIGN KEY (member_id, starts_at) REFERENCES ac_weekly_trial_term(member_id, starts_at)
);

CREATE TABLE IF NOT EXISTS ac_company_github (
    company_id bigint PRIMARY KEY REFERENCES ac_company(id) ON DELETE CASCADE,
    github_id bigint NOT NULL CHECK (github_id > 0),
    login varchar(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS ac_profile (
    member_id bigint PRIMARY KEY REFERENCES ac_member(id) ON DELETE CASCADE,
    first_name text NOT NULL,
    last_name text NOT NULL,
    title text NOT NULL,
    gender text NOT NULL,
    age smallint NOT NULL CHECK (age BETWEEN 1 AND 125),
    nationality text NOT NULL,
    country text NOT NULL,
    city text NOT NULL,
    communication text NOT NULL,
    hair_style text NOT NULL,
    hair text NOT NULL,
    skin text NOT NULL,
    shirt text NOT NULL,
    bottom_style text NOT NULL,
    bottom text NOT NULL,
    shoes text NOT NULL
);

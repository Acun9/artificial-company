CREATE TABLE IF NOT EXISTS ac_company (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS ac_project (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id bigint NOT NULL REFERENCES ac_company(id),
    name varchar(100) NOT NULL,
    UNIQUE (id, company_id)
);

CREATE TABLE IF NOT EXISTS ac_member (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    company_id bigint NOT NULL,
    project_id bigint NOT NULL,
    name varchar(100) NOT NULL,
    username varchar(100) NOT NULL UNIQUE,
    password_hash text NOT NULL,
    role varchar(16) NOT NULL CHECK (role IN ('owner', 'employee')),
    FOREIGN KEY (project_id, company_id) REFERENCES ac_project(id, company_id),
    UNIQUE (id, project_id, company_id)
);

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

CREATE INDEX IF NOT EXISTS ac_task_project ON ac_task(company_id, project_id, assignee_id);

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

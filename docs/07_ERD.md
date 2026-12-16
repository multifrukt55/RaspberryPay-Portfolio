# RaspberryPay — ERD

`owner_id` хранится в root tables. Доступ к child rows наследуется через внешние ключи и RLS joins.

```mermaid
erDiagram
    AUTH_USERS ||--o| APP_USERS : binds
    APP_USERS ||--o{ CLIENTS : owns
    APP_USERS ||--o{ OPERATIONS : owns
    APP_USERS ||--o{ SHIFTS : owns
    APP_USERS ||--o{ USER_ACTIVITY_EVENTS : produces
    APP_USERS ||--o{ CLIENT_TAGS : owns
    APP_USERS ||--o{ LOCATIONS : owns
    APP_USERS o|--o{ PRODUCTS : owns_custom
    APP_USERS o|--o{ CONTAINER_TYPES : owns_custom

    CLIENTS o|--o{ OPERATIONS : linked_client
    SHIFTS o|--o{ OPERATIONS : groups
    OPERATIONS ||--|{ OPERATION_ITEMS : cascade
    PRODUCTS ||--o{ OPERATION_ITEMS : product
    OPERATION_ITEMS ||--|{ MEASUREMENTS : cascade
    CONTAINER_TYPES o|--o{ MEASUREMENTS : primary_tare
    MEASUREMENTS ||--o{ MEASUREMENT_TARES : cascade
    CONTAINER_TYPES o|--o{ MEASUREMENT_TARES : additional_tare

    CLIENTS ||--o{ CLIENT_TAG_LINKS : tagged
    CLIENT_TAGS ||--o{ CLIENT_TAG_LINKS : tag
    CLIENTS ||--o{ CLIENT_MONEY_DEBTS : money_debt
    CLIENTS ||--o{ CLIENT_CONTAINER_DEBTS : container_debt
    CONTAINER_TYPES ||--o{ CLIENT_CONTAINER_DEBTS : type

    AUTH_USERS {
        UUID id PK
    }
    APP_USERS {
        UUID id PK
        BIGINT telegram_user_id UK
        UUID auth_user_id FK,UK
        TEXT display_name
        TEXT currency "default BYN"
        TIMESTAMPTZ last_seen_at
    }
    USER_ACTIVITY_EVENTS {
        UUID id PK
        UUID app_user_id FK
        TEXT event_type
        TIMESTAMPTZ created_at
    }
    CLIENTS {
        UUID id PK
        UUID owner_id FK
        TEXT name
        TEXT location
        BOOLEAN archived
    }
    SHIFTS {
        UUID id PK
        UUID owner_id FK
        TIMESTAMPTZ opened_at
        TIMESTAMPTZ closed_at
        TEXT closing_note
        BOOLEAN is_edited
    }
    OPERATIONS {
        UUID id PK
        UUID owner_id FK
        UUID client_id FK
        UUID shift_id FK
        TEXT type
        NUMERIC total_net_weight
        NUMERIC total_amount
        BOOLEAN is_edited
    }
    OPERATION_ITEMS {
        UUID id PK
        UUID operation_id FK
        UUID product_id FK
        NUMERIC price
        INT position
    }
    MEASUREMENTS {
        UUID id PK
        UUID operation_item_id FK
        UUID container_type_id FK
        NUMERIC custom_container_weight
        INT container_count
        NUMERIC gross_weight
        INT position
    }
    MEASUREMENT_TARES {
        UUID id PK
        UUID measurement_id FK
        UUID container_type_id FK
        NUMERIC custom_container_weight
        INT container_count
        INT position
    }
    PRODUCTS {
        UUID id PK
        UUID owner_id FK "NULL = global"
        TEXT name
    }
    CONTAINER_TYPES {
        UUID id PK
        UUID owner_id FK "NULL = global"
        TEXT name
        NUMERIC weight
    }
    CLIENT_TAGS {
        UUID id PK
        UUID owner_id FK
        TEXT name
    }
    CLIENT_TAG_LINKS {
        UUID client_id FK
        UUID tag_id FK
    }
    LOCATIONS {
        UUID id PK
        UUID owner_id FK
        TEXT name
    }
    CLIENT_MONEY_DEBTS {
        UUID id PK
        UUID client_id FK
        TEXT side
        NUMERIC amount
    }
    CLIENT_CONTAINER_DEBTS {
        UUID id PK
        UUID client_id FK
        UUID container_type_id FK
        TEXT side
        INT quantity
    }
```

`clients.location` хранится как text и не связан FK с `locations`. `container_movements` намеренно не показан в основной диаграмме: это закрытая RLS legacy-table, не участвующая в текущем runtime.

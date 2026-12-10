/**
 * Единый источник пользовательской терминологии.
 *
 * Продуктовые сущности называются одинаково во всём интерфейсе:
 * организация → пространство → репозиторий → заметка.
 * Русские существительные даны в нужных падежах, чтобы в тексте не появлялись
 * разнобойные формулировки вроде «папка» или «хранилище».
 */
export const TERMS = {
  /** Название продукта. В интерфейсе допустимо только как имя собственное. */
  product: 'Vault',

  organization: 'Организация',
  organizationLower: 'организация',
  organizationGenitive: 'организации',
  organizationAccusative: 'организацию',
  organizationPlural: 'Организации',
  organizationPluralGenitive: 'организаций',

  space: 'Пространство',
  spaceLower: 'пространство',
  spaceGenitive: 'пространства',
  spacePrepositional: 'пространстве',
  spacePlural: 'Пространства',
  spacePluralGenitive: 'пространств',

  repository: 'Репозиторий',
  repositoryLower: 'репозиторий',
  repositoryAccusative: 'репозиторий',
  repositoryGenitive: 'репозитория',
  repositoryDative: 'репозиторию',
  /** Совпадает с предложным падежом единственного числа. */
  repositoryPlural: 'репозитории',
  repositoryPluralCapital: 'Репозитории',
  repositoryPluralGenitive: 'репозиториев',
  repositoryPluralGenitiveCapital: 'Репозиториев',
  repositoryPluralDative: 'репозиториям',
  repositoryPluralInstrumental: 'репозиториями',
} as const;

export const MODE_LABELS = {
  reading: 'Чтение',
  live: 'Live',
  source: 'Код',
} as const;

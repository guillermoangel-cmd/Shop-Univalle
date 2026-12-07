import type { RecentSearchesPort } from '../../domain/ports/recent-searches.port'

export class ManageRecentSearchesUseCase {
  private readonly recentSearches: RecentSearchesPort

  constructor(recentSearches: RecentSearchesPort) {
    this.recentSearches = recentSearches
  }

  list(scope: string) {
    return this.recentSearches.list(scope)
  }

  save(scope: string, query: string) {
    const normalizedQuery = query.trim()
    return normalizedQuery
      ? this.recentSearches.save(scope, normalizedQuery)
      : this.recentSearches.list(scope)
  }

  remove(scope: string, query: string) {
    return this.recentSearches.remove(scope, query)
  }
}

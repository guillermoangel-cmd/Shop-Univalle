import type { SearchSuggestionsPort } from '../../domain/ports/search-suggestions.port'

export class GetSearchSuggestionsUseCase {
  private readonly suggestions: SearchSuggestionsPort

  constructor(suggestions: SearchSuggestionsPort) {
    this.suggestions = suggestions
  }

  execute(query: string, profileId?: string, signal?: AbortSignal) {
    return this.suggestions.find(query, profileId, signal)
  }
}

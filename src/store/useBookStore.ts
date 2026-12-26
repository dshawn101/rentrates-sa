import { create } from 'zustand';
import { bookLoadError, countWords } from '../lib/book-stats';
import { supabase } from '../lib/supabase';
import { useToastStore } from './useToastStore';

export interface Book {
  id: string;
  user_id: string;
  title: string;
  folder_id?: string|null;
  status: 'draft' | 'outline' | 'writing' | 'formatting' | 'published';
  tier_created: string;
  wordCount?: number;
  chapterCount?: number;
  lastEditedChapter?: { id: string; title: string; updatedAt: string; orderIndex: number };
  metadata: Record<string, any>;
  created_at: string;
  updated_at: string;
}

interface BookStore {
  books: Book[];
  isLoading: boolean;
  error: string | null;
  reset: () => void;
  setChapterCount: (id: string, count: number) => void;
  setWordCount: (id: string, count: number) => void;
  fetchBooks: () => Promise<void>;
  createBook: (title: string, metadata?: Record<string, any>, folderId?:string|null) => Promise<Book | null>;
  updateBook: (id: string, changes: Partial<Pick<Book, 'title' | 'metadata' | 'status'>>) => Promise<void>;
  deleteBook: (id: string) => Promise<void>;
  duplicateBook: (id: string) => Promise<void>;
}

let latestBookRequest = 0;

export const useBookStore = create<BookStore>((set, get) => ({
  books: [],
  isLoading: false,
  error: null,
  reset: () => { latestBookRequest++; set({ books: [], error: null, isLoading: false }); },
  setChapterCount: (id,count) => set(state=>({books:state.books.map(book=>book.id===id?{...book,chapterCount:count}:book)})),
  setWordCount: (id, count) => set(state => ({ books: state.books.map(book => book.id === id ? { ...book, wordCount: count } : book) })),

  fetchBooks: async () => {
    const request = ++latestBookRequest;
    set({ isLoading: true, error: null });
    try {
      const { data, error } = await supabase
        .from('books')
        .select('*, chapters(id, title, content, content_format, deleted_at, updated_at, order_index)')
        .order('updated_at', { ascending: false });

      if (request !== latestBookRequest) return;
      if (error) throw error;
      set({ books: (data || []).map(({ chapters, ...book }) => {
        const savedChapters = (chapters || []).filter((ch:{deleted_at?:string|null})=>!ch.deleted_at) as { id: string; title: string; content: string | null; content_format?: 'plain'|'markdown'; deleted_at?: string|null; updated_at: string; order_index: number }[];
        const latest = savedChapters.filter(ch => ch.content?.trim() && Number.isFinite(Date.parse(ch.updated_at)))
          .sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0];
        return { ...book,
          chapterCount:savedChapters.length,
          wordCount: savedChapters.reduce((sum, chapter) => sum + countWords(chapter.content,chapter.content_format), 0),
          lastEditedChapter: latest ? { id: latest.id, title: latest.title, updatedAt: latest.updated_at, orderIndex: latest.order_index } : undefined,
        };
      }).sort((a, b) => Math.max(Date.parse(b.updated_at) || 0, Date.parse(b.lastEditedChapter?.updatedAt || '') || 0) - Math.max(Date.parse(a.updated_at) || 0, Date.parse(a.lastEditedChapter?.updatedAt || '') || 0)) });
    } catch (error: unknown) {
      if (request === latestBookRequest) set({ error: bookLoadError(error), books: [] });
    } finally {
      if (request === latestBookRequest) set({ isLoading: false });
    }
  },

  createBook: async (title, metadata = {}, folderId = null) => {
    set({ isLoading: true });
    try {
      const { data: userResponse } = await supabase.auth.getUser();
      if (!userResponse.user) throw new Error("User not authenticated");

      const { data, error } = await supabase
        .from('books')
        .insert([{
          title,
          user_id: userResponse.user.id,
          metadata,
          folder_id:folderId,
          status: 'draft',
          tier_created: 'free' // Should ideally pull from profile
        }])
        .select()
        .single();

      if (error) throw error;

      set((state) => ({ books: [data, ...state.books] }));
      useToastStore.getState().addToast('Book created successfully', 'success');
      return data;
    } catch (error: any) {
      useToastStore.getState().addToast(error.message || 'Failed to create book', 'error');
      return null;
    } finally {
      set({ isLoading: false });
    }
  },

  updateBook: async (id, changes) => {
    const { data, error } = await supabase.from('books')
      .update({ ...changes, updated_at: new Date().toISOString() }).eq('id', id).select().single();
    if (error) throw error;
    set(state => ({ books: state.books.map(book => book.id === id ? { ...book, ...data, wordCount: book.wordCount } : book) }));
  },

  deleteBook: async (id) => {
    try {
      const { error } = await supabase.from('books').delete().eq('id', id);
      if (error) throw error;

      set((state) => ({ books: state.books.filter(b => b.id !== id) }));
      useToastStore.getState().addToast('Book deleted', 'info');
    } catch (error: any) {
      useToastStore.getState().addToast(error.message || 'Failed to delete book', 'error');
    }
  },

  duplicateBook: async (id) => {
     try {
        const bookToDuplicate = get().books.find(b => b.id === id);
        if (!bookToDuplicate) return;

        const metadata = { ...bookToDuplicate.metadata };
        delete metadata.coverPath; delete metadata.coverWidth; delete metadata.coverHeight; delete metadata.coverUrl;
        delete metadata.premiseFit; delete metadata.bookProfile;
        await get().createBook(`${bookToDuplicate.title} (Copy)`, metadata);
     } catch (error: any) {
         useToastStore.getState().addToast(error.message || 'Failed to duplicate book', 'error');
     }
  }
}));

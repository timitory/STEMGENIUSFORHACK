import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Header } from "@/components/dashboard/Header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PDFDocumentReader } from "@/components/pastQuestions/PDFDocumentReader";
import type { PastQuestionCollection } from "@/types/pastQuestions";
import {
  Plus, BookOpen, Edit2, Trash2, Upload, Eye, EyeOff, Loader2,
  ArrowLeft, FolderOpen, Package, ArrowUp, ArrowDown, Share2, ExternalLink, Search
} from "lucide-react";

interface PublisherCollection {
  id: string;
  owner_id: string;
  parent_collection_id?: string | null;
  institution_id?: string | null;
  institution_tag?: string | null;
  academic_level?: string | null;
  instruction_note?: string | null;
  title: string;
  description: string | null;
  cover_image_url: string | null;
  cover_image_path: string | null;
  category: string | null;
  is_published: boolean;
  display_order: number;
  created_at: string;
  updated_at: string;
  item_count?: number;
  subfolder_count?: number;
  owner_name?: string;
}

interface CollectionItem {
  id: string;
  collection_id: string;
  submission_id: string | null;
  book_id: string | null;
  past_question_collection_id: string | null;
  display_order: number;
  user_submitted_collections?: {
    id: string;
    title: string;
    institution_name: string;
    course_title: string;
    course_code: string | null;
    academic_session: string;
    academic_level: string | null;
    cover_image_url: string | null;
    status: string;
  } | null;
  books?: {
    id: string;
    title: string;
    category: string | null;
    cover_image_url: string | null;
    product_type: string | null;
    file_format?: string | null;
    is_free?: boolean | null;
  } | null;
  past_question_collections?: PastQuestionCollection & {
    instruction_note?: string | null;
    resource_kind?: string | null;
  } | null;
}

export default function PublisherCollections() {
  const navigate = useNavigate();
  const { collectionId, publisherId } = useParams<{ collectionId?: string; publisherId?: string }>();

  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [collections, setCollections] = useState<PublisherCollection[]>([]);
  const [curatedFolders, setCuratedFolders] = useState<PublisherCollection[]>([]);
  const [subfolders, setSubfolders] = useState<PublisherCollection[]>([]);
  const [parentCollection, setParentCollection] = useState<PublisherCollection | null>(null);
  const [availableSubmissions, setAvailableSubmissions] = useState<any[]>([]);
  const [availableBooks, setAvailableBooks] = useState<any[]>([]);
  const [availablePQCollections, setAvailablePQCollections] = useState<any[]>([]);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [selectedCollection, setSelectedCollection] = useState<PublisherCollection | null>(null);
  const [collectionItems, setCollectionItems] = useState<CollectionItem[]>([]);
  const [publisherProfile, setPublisherProfile] = useState<{ id: string; name: string } | null>(null);

  // Create / Edit dialog state
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingCollection, setEditingCollection] = useState<PublisherCollection | null>(null);
  const [formParentId, setFormParentId] = useState<string | null>(null);
  const [formInstitutionId, setFormInstitutionId] = useState<string>("none");
  const [formAcademicLevel, setFormAcademicLevel] = useState<string>("");
  const [institutionsList, setInstitutionsList] = useState<Array<{ id: string; name: string; short_code: string }>>([]);
  const [folderSchoolFilter, setFolderSchoolFilter] = useState<string>("all");
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formCategory, setFormCategory] = useState("");
  const [formInstructionNote, setFormInstructionNote] = useState("");
  const [formIsPublished, setFormIsPublished] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [removeExistingCover, setRemoveExistingCover] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Add items dialog
  const [showAddItemsDialog, setShowAddItemsDialog] = useState(false);
  const [readerCollection, setReaderCollection] = useState<PastQuestionCollection | null>(null);
  const [readerOpen, setReaderOpen] = useState(false);

  useEffect(() => {
    init();
  }, [collectionId, publisherId]);

  const init = async () => {
    setLoading(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const currentUser = session?.user ?? null;
      setUser(currentUser);

      if (currentUser) {
        const [{ data: prof }, { data: instRows }] = await Promise.all([
          supabase.from("profiles").select("*").eq("id", currentUser.id).maybeSingle(),
          supabase.from("institutions").select("id, name, short_code").eq("is_active", true).order("name"),
        ]);
        if (prof) setProfile(prof);
        if (instRows) setInstitutionsList(instRows as Array<{ id: string; name: string; short_code: string }>);
      } else {
        const { data: instRows } = await supabase
          .from("institutions")
          .select("id, name, short_code")
          .eq("is_active", true)
          .order("name");
        if (instRows) setInstitutionsList(instRows as Array<{ id: string; name: string; short_code: string }>);
      }

      if (collectionId) {
        // Direct collection detail view (public if published, or owner)
        const { data: col, error } = await (supabase as any)
          .from("publisher_collections")
          .select("*")
          .eq("id", collectionId)
          .maybeSingle();

        if (error || !col) {
          toast.error("Collection not found or unavailable.");
          setSelectedCollection(null);
        } else {
          const { data: ownerProf } = await supabase
            .from("profiles")
            .select("id, name")
            .eq("id", col.owner_id)
            .maybeSingle();
          setSelectedCollection({ ...col, owner_name: ownerProf?.name || "Publisher" });
          await fetchSubfoldersAndParent(col);
          await fetchCollectionItems(col.id);
          if (currentUser && currentUser.id === col.owner_id) {
            await fetchAvailableCatalogResources();
          }
        }
      } else if (publisherId) {
        // Public publisher profile collections view
        const { data: pubProf } = await supabase
          .from("profiles")
          .select("id, name")
          .eq("id", publisherId)
          .maybeSingle();
        setPublisherProfile(pubProf || { id: publisherId, name: "Publisher" });

        let query = (supabase as any)
          .from("publisher_collections")
          .select("*")
          .eq("owner_id", publisherId)
          .is("parent_collection_id", null)
          .order("display_order", { ascending: true });

        if (!currentUser || currentUser.id !== publisherId) {
          query = query.eq("is_published", true);
        }
        const { data } = await query;
        await enrichAndSetCollections(data || []);
        if (currentUser && currentUser.id === publisherId) {
          await fetchAvailableCatalogResources();
        }
      } else {
        // Owner's /my-collections management view + public library folders
        if (!currentUser) {
          navigate("/auth?returnUrl=/my-collections");
          return;
        }
        setSelectedCollection(null);
        setSubfolders([]);
        setParentCollection(null);
        await Promise.all([
          fetchCollections(currentUser.id),
          fetchCuratedLibraryFolders(currentUser.id),
          fetchAvailableCatalogResources(),
        ]);
      }
    } finally {
      setLoading(false);
    }
  };

  const enrichFolders = async (cols: PublisherCollection[]): Promise<PublisherCollection[]> => {
    if (cols.length === 0) return [];
    const colIds = cols.map((c) => c.id);
    const [{ data: items }, { data: subs }] = await Promise.all([
      (supabase as any)
        .from("publisher_collection_items")
        .select("collection_id")
        .in("collection_id", colIds),
      (supabase as any)
        .from("publisher_collections")
        .select("parent_collection_id")
        .in("parent_collection_id", colIds),
    ]);

    const counts: Record<string, number> = {};
    (items || []).forEach((it: any) => {
      counts[it.collection_id] = (counts[it.collection_id] || 0) + 1;
    });
    const subCounts: Record<string, number> = {};
    (subs || []).forEach((sf: any) => {
      if (sf.parent_collection_id) {
        subCounts[sf.parent_collection_id] = (subCounts[sf.parent_collection_id] || 0) + 1;
      }
    });

    return cols.map((c) => ({
      ...c,
      item_count: counts[c.id] || 0,
      subfolder_count: subCounts[c.id] || 0,
    }));
  };

  const enrichAndSetCollections = async (cols: PublisherCollection[]) => {
    setCollections(await enrichFolders(cols));
  };

  const fetchCollections = async (userId: string) => {
    const { data, error } = await (supabase as any)
      .from("publisher_collections")
      .select("*")
      .eq("owner_id", userId)
      .is("parent_collection_id", null)
      .order("display_order", { ascending: true });
    if (!error && data) {
      await enrichAndSetCollections(data);
    }
  };

  const fetchCuratedLibraryFolders = async (currentUserId: string) => {
    const { data, error } = await (supabase as any)
      .from("publisher_collections")
      .select("*")
      .is("parent_collection_id", null)
      .eq("is_published", true)
      .neq("owner_id", currentUserId)
      .order("display_order", { ascending: true })
      .limit(20);
    if (!error && data) {
      setCuratedFolders(await enrichFolders(data));
    }
  };

  const fetchSubfoldersAndParent = async (col: PublisherCollection) => {
    const [{ data: children }, parentRes] = await Promise.all([
      (supabase as any)
        .from("publisher_collections")
        .select("*")
        .eq("parent_collection_id", col.id)
        .order("display_order", { ascending: true }),
      col.parent_collection_id
        ? (supabase as any)
            .from("publisher_collections")
            .select("*")
            .eq("id", col.parent_collection_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    setSubfolders(await enrichFolders(children || []));
    setParentCollection(parentRes?.data || null);
  };

  const fetchAvailableCatalogResources = async () => {
    const [subsRes, booksRes, pqRes] = await Promise.all([
      (supabase as any)
        .from("user_submitted_collections")
        .select("id, submitted_by, title, institution_name, course_title, course_code, academic_session, cover_image_url, status")
        .in("status", ["approved", "published"])
        .order("created_at", { ascending: false })
        .limit(80),
      supabase
        .from("books")
        .select("id, author_id, title, category, cover_image_url, product_type, is_free, price")
        .eq("is_approved", true)
        .eq("is_archived", false)
        .order("created_at", { ascending: false })
        .limit(80),
      (supabase as any)
        .from("past_question_collections")
        .select("id, title, compiler_name, subject, course_code, academic_level, cover_image_url")
        .eq("is_published", true)
        .order("created_at", { ascending: false })
        .limit(80),
    ]);

    if (!subsRes.error && subsRes.data) setAvailableSubmissions(subsRes.data);
    if (!booksRes.error && booksRes.data) setAvailableBooks(booksRes.data);
    if (!pqRes.error && pqRes.data) setAvailablePQCollections(pqRes.data);
  };

  const fetchCollectionItems = async (colId: string) => {
    const { data, error } = await (supabase as any)
      .from("publisher_collection_items")
      .select(`
        *,
        user_submitted_collections(id, title, institution_name, course_title, course_code, academic_session, academic_level, cover_image_url, status),
        books(id, title, category, cover_image_url, product_type, file_format, is_free),
        past_question_collections(*)
      `)
      .eq("collection_id", colId)
      .order("display_order", { ascending: true });
    if (!error && data) setCollectionItems(data);
  };

  const uploadCollectionCover = async (file: File, userId: string): Promise<{ url: string; path: string }> => {
    const ext = file.name.split(".").pop()?.toLowerCase() || "jpg";
    // Folder must start with userId to satisfy book-covers RLS
    const fileName = `${userId}/collection-covers/${crypto.randomUUID()}.${ext}`;
    const { error } = await supabase.storage
      .from("book-covers")
      .upload(fileName, file, { contentType: file.type, upsert: false });
    if (error) throw error;
    const { data } = supabase.storage.from("book-covers").getPublicUrl(fileName);
    return { url: data.publicUrl, path: fileName };
  };

  const openCreateDialog = (parentId: string | null = null) => {
    setEditingCollection(null);
    setFormParentId(parentId);
    setFormInstitutionId("none");
    setFormAcademicLevel("");
    setFormTitle("");
    setFormDescription("");
    setFormCategory("");
    setFormInstructionNote("");
    setFormIsPublished(true);
    setCoverFile(null);
    setCoverPreview(null);
    setRemoveExistingCover(false);
    setShowCreateDialog(true);
  };

  const openEditDialog = (collection: PublisherCollection) => {
    setEditingCollection(collection);
    setFormParentId(collection.parent_collection_id || null);
    setFormInstitutionId(collection.institution_id || "none");
    setFormAcademicLevel(collection.academic_level || "");
    setFormTitle(collection.title);
    setFormDescription(collection.description || "");
    setFormCategory(collection.category || "");
    setFormInstructionNote(collection.instruction_note || "");
    setFormIsPublished(collection.is_published);
    setCoverFile(null);
    setCoverPreview(collection.cover_image_url || null);
    setRemoveExistingCover(false);
    setShowCreateDialog(true);
  };

  const handleSaveCollection = async () => {
    if (!user) return;
    if (!formTitle.trim()) {
      toast.error("Collection title is required");
      return;
    }
    setIsSaving(true);
    try {
      let coverUrl = removeExistingCover ? null : (editingCollection?.cover_image_url || null);
      let coverPath = removeExistingCover ? null : (editingCollection?.cover_image_path || null);

      if ((removeExistingCover || coverFile) && editingCollection?.cover_image_path) {
        await supabase.storage.from("book-covers").remove([editingCollection.cover_image_path]);
      }

      if (coverFile) {
        const result = await uploadCollectionCover(coverFile, user.id);
        coverUrl = result.url;
        coverPath = result.path;
      }

      const selectedInstObj = institutionsList.find((i) => i.id === formInstitutionId);
      const payload = {
        title: formTitle.trim(),
        description: formDescription.trim() || null,
        category: formCategory.trim() || null,
        instruction_note: formInstructionNote.trim() || null,
        institution_id: formInstitutionId !== "none" ? formInstitutionId : null,
        institution_tag: selectedInstObj?.short_code || editingCollection?.institution_tag || null,
        academic_level: formAcademicLevel.trim() || null,
        parent_collection_id: formParentId,
        is_published: formIsPublished,
        cover_image_url: coverUrl,
        cover_image_path: coverPath,
        updated_at: new Date().toISOString(),
      };

      if (editingCollection) {
        const { data: updated, error } = await (supabase as any)
          .from("publisher_collections")
          .update(payload)
          .eq("id", editingCollection.id)
          .eq("owner_id", user.id)
          .select("*")
          .single();
        if (error) throw error;
        if (selectedCollection?.id === editingCollection.id && updated) {
          setSelectedCollection({ ...updated, owner_name: selectedCollection.owner_name });
        }
        toast.success("Collection updated!");
      } else {
        const { error } = await (supabase as any)
          .from("publisher_collections")
          .insert({
            ...payload,
            owner_id: user.id,
            display_order: formParentId ? subfolders.length : collections.length,
          });
        if (error) throw error;
        toast.success(formParentId ? "Subfolder created!" : "Collection created!");
      }

      setShowCreateDialog(false);
      await fetchCollections(user.id);
      if (selectedCollection) {
        await fetchSubfoldersAndParent(selectedCollection);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to save collection");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteCollection = async (collection: PublisherCollection) => {
    if (!user) return;
    if (!confirm(`Delete "${collection.title}"? The books/compilations inside will NOT be deleted.`)) return;
    try {
      const { error } = await (supabase as any)
        .from("publisher_collections")
        .delete()
        .eq("id", collection.id)
        .eq("owner_id", user.id);
      if (error) throw error;
      if (collection.cover_image_path) {
        await supabase.storage.from("book-covers").remove([collection.cover_image_path]);
      }
      toast.success("Collection deleted. Underlying resources remain safely in the library.");
      setCollections((prev) => prev.filter((c) => c.id !== collection.id));
      if (selectedCollection?.id === collection.id) {
        setSelectedCollection(null);
        if (collectionId) navigate("/my-collections");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to delete collection");
    }
  };

  const togglePublish = async (collection: PublisherCollection) => {
    if (!user) return;
    const nextState = !collection.is_published;
    const { error } = await (supabase as any)
      .from("publisher_collections")
      .update({ is_published: nextState, updated_at: new Date().toISOString() })
      .eq("id", collection.id)
      .eq("owner_id", user.id);
    if (!error) {
      setCollections((prev) => prev.map((c) => (c.id === collection.id ? { ...c, is_published: nextState } : c)));
      if (selectedCollection?.id === collection.id) {
        setSelectedCollection({ ...selectedCollection, is_published: nextState });
      }
      toast.success(nextState ? "Collection published!" : "Collection unpublished");
    }
  };

  const addItemToCollection = async (
    colId: string,
    target: { submissionId?: string; bookId?: string; pqCollectionId?: string }
  ) => {
    const alreadyExists = collectionItems.some(
      (it) =>
        (target.submissionId && it.submission_id === target.submissionId) ||
        (target.bookId && it.book_id === target.bookId) ||
        (target.pqCollectionId && it.past_question_collection_id === target.pqCollectionId)
    );
    if (alreadyExists) {
      toast.info("This resource is already in the collection.");
      return;
    }
    const { error } = await (supabase as any)
      .from("publisher_collection_items")
      .insert({
        collection_id: colId,
        submission_id: target.submissionId || null,
        book_id: target.bookId || null,
        past_question_collection_id: target.pqCollectionId || null,
        display_order: collectionItems.length,
      });
    if (!error) {
      toast.success("Added to collection!");
      await fetchCollectionItems(colId);
      if (user) await fetchCollections(user.id);
    } else {
      toast.error("Failed to add resource to collection: " + error.message);
    }
  };

  const removeItemFromCollection = async (itemId: string) => {
    const { error } = await (supabase as any)
      .from("publisher_collection_items")
      .delete()
      .eq("id", itemId);
    if (!error) {
      setCollectionItems((prev) => prev.filter((i) => i.id !== itemId));
      toast.success("Removed from collection (resource remains in library).");
      if (user) await fetchCollections(user.id);
    }
  };

  const moveItem = async (index: number, direction: "up" | "down") => {
    const targetIndex = direction === "up" ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= collectionItems.length) return;

    const reordered = [...collectionItems];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(targetIndex, 0, moved);

    setCollectionItems(reordered);

    // Persist new order
    await Promise.all(
      reordered.map((item, idx) =>
        (supabase as any)
          .from("publisher_collection_items")
          .update({ display_order: idx })
          .eq("id", item.id)
      )
    );
    toast.success("Order updated");
  };

  const shareCollection = async (col: PublisherCollection) => {
    const url = `${window.location.origin}/collections/${col.id}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: col.title, text: col.description || col.title, url });
      } catch {
        // cancelled
      }
    } else {
      await navigator.clipboard.writeText(url);
      toast.success("Collection link copied!");
    }
  };

  const openCollection = async (collection: PublisherCollection) => {
    setSelectedCollection(collection);
    await Promise.all([
      fetchSubfoldersAndParent(collection),
      fetchCollectionItems(collection.id),
    ]);
  };

  const isOwner = Boolean(user && selectedCollection && user.id === selectedCollection.owner_id);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background flex flex-col">
      <Header
        userName={profile?.name || "Visitor"}
        isPremium={profile?.is_premium || false}
        onSignOut={() => supabase.auth.signOut()}
      />

      <main className="flex-1 max-w-5xl mx-auto w-full px-4 sm:px-6 py-8 space-y-6">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                if (parentCollection) {
                  openCollection(parentCollection);
                } else if (selectedCollection && !collectionId) {
                  setSelectedCollection(null);
                  setSubfolders([]);
                  setParentCollection(null);
                } else if (selectedCollection && collectionId) {
                  navigate("/my-collections");
                } else {
                  navigate("/past-questions/university");
                }
              }}
              className="gap-2 text-xs text-muted-foreground hover:text-foreground -ml-2"
            >
              <ArrowLeft className="w-4 h-4" />
              {parentCollection
                ? `Back to ${parentCollection.title}`
                : selectedCollection
                  ? "All Library Folders"
                  : "Back to University Library"}
            </Button>
          </div>

          {!selectedCollection && !publisherId && (
            <Button onClick={() => openCreateDialog(null)} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2 text-xs">
              <Plus className="w-4 h-4" /> New Collection Folder
            </Button>
          )}
        </div>

        {!selectedCollection && (
          <div>
            <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
              <FolderOpen className="w-6 h-6 text-primary" />
              {publisherProfile ? `${publisherProfile.name}'s Collections` : "My Library Collections"}
            </h1>
            <p className="text-sm text-muted-foreground mt-1">
              {publisherProfile
                ? "Explore organized past question series and compilations."
                : "Organize your uploaded past questions and compilations into structured series."}
            </p>
          </div>
        )}

        {selectedCollection ? (
          /* Collection Detail View */
          <div className="space-y-6">
            <Card className="p-6 glass-card border-border/60 flex flex-col sm:flex-row gap-5">
              {selectedCollection.cover_image_url ? (
                <img
                  src={selectedCollection.cover_image_url}
                  alt={selectedCollection.title}
                  className="w-28 h-40 object-cover rounded-xl border border-border/60 shrink-0 shadow-sm"
                />
              ) : (
                <div className="w-28 h-40 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                  <FolderOpen className="w-10 h-10 text-primary/60" />
                </div>
              )}

              <div className="flex-1 space-y-3">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h2 className="font-bold text-xl text-foreground">{selectedCollection.title}</h2>
                      <Badge variant={selectedCollection.is_published ? "default" : "secondary"} className="text-xs">
                        {selectedCollection.is_published ? "Published" : "Draft"}
                      </Badge>
                      {selectedCollection.category && (
                        <Badge variant="outline" className="text-xs border-border/60">
                          {selectedCollection.category}
                        </Badge>
                      )}
                    </div>
                    {selectedCollection.owner_name && (
                      <p className="text-xs text-muted-foreground mt-1">
                        Curated by <span className="font-semibold text-foreground">{selectedCollection.owner_name}</span> · {collectionItems.length} resource{collectionItems.length !== 1 ? "s" : ""}
                      </p>
                    )}
                  </div>
                </div>

                {selectedCollection.description && (
                  <p className="text-sm text-muted-foreground leading-relaxed">{selectedCollection.description}</p>
                )}

                {selectedCollection.instruction_note && (
                  <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                    <BookOpen className="w-4 h-4 shrink-0 text-amber-500" />
                    <span><strong>General Instruction:</strong> {selectedCollection.instruction_note}</span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {selectedCollection.is_published && (
                    <Button variant="outline" size="sm" onClick={() => shareCollection(selectedCollection)} className="text-xs gap-1.5 border-border/60">
                      <Share2 className="w-3.5 h-3.5" /> Share
                    </Button>
                  )}
                  {isOwner && (
                    <>
                      <Button variant="outline" size="sm" onClick={() => openEditDialog(selectedCollection)} className="text-xs gap-1.5 border-border/60">
                        <Edit2 className="w-3.5 h-3.5" /> Edit
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => togglePublish(selectedCollection)} className="text-xs gap-1.5 border-border/60">
                        {selectedCollection.is_published ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        {selectedCollection.is_published ? "Unpublish" : "Publish"}
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => openCreateDialog(selectedCollection.id)} className="text-xs gap-1.5 border-border/60">
                        <FolderOpen className="w-3.5 h-3.5" /> New Subfolder
                      </Button>
                      <Button size="sm" onClick={() => setShowAddItemsDialog(true)} className="text-xs gap-1.5 bg-primary text-primary-foreground">
                        <Plus className="w-3.5 h-3.5" /> Add Resources
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => handleDeleteCollection(selectedCollection)} className="text-xs gap-1.5 text-destructive hover:text-destructive">
                        <Trash2 className="w-3.5 h-3.5" /> Delete Collection
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </Card>

            {/* Subfolders inside this Folder */}
            {subfolders.length > 0 && (
              <div className="space-y-3">
                <h3 className="text-sm font-bold uppercase tracking-wider text-muted-foreground flex items-center gap-2">
                  <FolderOpen className="w-4 h-4 text-primary" />
                  Subfolders ({subfolders.length})
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                  {subfolders.map((sub) => (
                    <Card
                      key={sub.id}
                      onClick={() => openCollection(sub)}
                      className="p-4 glass-card border-primary/25 hover:border-primary/60 transition-all cursor-pointer space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="w-9 h-9 rounded-lg bg-primary/15 text-primary flex items-center justify-center shrink-0">
                          <FolderOpen className="w-5 h-5" />
                        </div>
                        <Badge variant="secondary" className="text-[10px]">
                          {sub.item_count ?? 0} slide{(sub.item_count ?? 0) !== 1 ? "s" : ""}
                        </Badge>
                      </div>
                      <h4 className="font-bold text-sm text-foreground">{sub.title}</h4>
                      {sub.description && (
                        <p className="text-[11px] text-muted-foreground line-clamp-2">{sub.description}</p>
                      )}
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {collectionItems.length === 0 && subfolders.length === 0 ? (
              <Card className="p-10 glass-card border-border/60 text-center">
                <Package className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm text-muted-foreground">No resources in this folder yet.</p>
                {isOwner && (
                  <Button size="sm" onClick={() => setShowAddItemsDialog(true)} className="mt-3 bg-primary text-primary-foreground text-xs">
                    Add Resources
                  </Button>
                )}
              </Card>
            ) : collectionItems.length > 0 ? (
              <div className="space-y-3">
                {collectionItems.map((item, idx) => {
                  const sub = item.user_submitted_collections;
                  const bk = item.books;
                  const pq = item.past_question_collections;
                  const displayTitle = bk?.title || pq?.title || sub?.title || "Library Resource";
                  const coverUrl = bk?.cover_image_url || pq?.cover_image_url || sub?.cover_image_url;
                  const kindLabel = bk
                    ? bk.file_format
                      ? `Textbook (${bk.file_format.toUpperCase()})`
                      : "Textbook / Slides"
                    : pq
                      ? pq.supported_formats?.length
                        ? `${pq.resource_kind === "video_lecture" ? "Video Lesson" : "Textbook"} (${pq.supported_formats.join("/")})`
                        : "Past Question Library"
                      : "Community Paper";
                  const metaLine = bk
                    ? `${bk.is_free ? "Free Digital Textbook" : bk.category || "Textbook"}`
                    : pq
                    ? `${pq.compiler_name}${pq.course_code ? ` · ${pq.course_code}` : ""}${pq.academic_level ? ` · ${pq.academic_level}` : ""}`
                    : `${sub?.institution_name || ""}${sub?.course_code ? ` · ${sub.course_code}` : ""}${sub?.academic_level ? ` · ${sub.academic_level}` : ""}${sub?.academic_session ? ` · ${sub.academic_session}` : ""}`;
                  const handleOpenItem = () => {
                    if (pq) {
                      setReaderCollection(pq);
                      setReaderOpen(true);
                    } else if (bk) {
                      navigate(`/marketplace/product/${bk.id}`);
                    } else {
                      navigate("/past-questions/university");
                    }
                  };

                  return (
                    <Card
                      key={item.id}
                      onClick={handleOpenItem}
                      className="p-4 glass-card border-border/60 hover:border-primary/40 transition-colors cursor-pointer flex items-center gap-4"
                    >
                      {coverUrl ? (
                        <img
                          src={coverUrl}
                          alt={displayTitle}
                          className="w-12 h-16 object-cover rounded-lg border border-border/60 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-16 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                          <BookOpen className="w-5 h-5 text-primary/70" />
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono text-muted-foreground">#{idx + 1}</span>
                          <Badge variant="outline" className="text-[10px]">{kindLabel}</Badge>
                          <p className="font-semibold text-sm text-foreground truncate">{displayTitle}</p>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          {metaLine}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleOpenItem}
                          className="text-xs gap-1"
                          title="Open in Past Question Reader"
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> Open
                        </Button>
                        {isOwner && (
                          <>
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={idx === 0}
                              onClick={() => moveItem(idx, "up")}
                              className="h-8 w-8"
                              title="Move up"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              disabled={idx === collectionItems.length - 1}
                              onClick={() => moveItem(idx, "down")}
                              className="h-8 w-8"
                              title="Move down"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => removeItemFromCollection(item.id)}
                              className="h-8 w-8 text-destructive hover:text-destructive"
                              title="Remove from collection"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : collections.length === 0 && curatedFolders.length === 0 ? (
          <Card className="p-12 glass-card border-border/60 text-center">
            <FolderOpen className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="font-bold text-lg text-foreground mb-2">No Collections Yet</h3>
            <p className="text-sm text-muted-foreground mb-4">
              {publisherProfile
                ? "This publisher has not published any collections yet."
                : "Create a collection to group your past question compilations by course, level, or exam series."}
            </p>
            {!publisherProfile && (
              <Button onClick={() => openCreateDialog(null)} className="bg-primary text-primary-foreground text-sm gap-2">
                <Plus className="w-4 h-4" /> Create First Collection
              </Button>
            )}
          </Card>
        ) : (
          <div className="space-y-8">
            {collections.length > 0 && (
              <div className="space-y-3">
                <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                  {publisherProfile ? "Published Folders" : "My Library Folders"}
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {collections.map((collection) => (
                    <Card
                      key={collection.id}
                      className="glass-card border-border/60 overflow-hidden hover:border-primary/40 transition-colors cursor-pointer flex flex-col"
                      onClick={() => openCollection(collection)}
                    >
                      <div className="p-4 flex gap-3.5 items-start">
                        {collection.cover_image_url ? (
                          <img
                            src={collection.cover_image_url}
                            alt={collection.title}
                            className="w-16 h-24 object-cover rounded-lg border border-border/60 shrink-0"
                          />
                        ) : (
                          <div className="w-16 h-24 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                            <FolderOpen className="w-6 h-6 text-primary/60" />
                          </div>
                        )}
                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="font-bold text-sm text-foreground line-clamp-2">{collection.title}</h3>
                            <Badge variant={collection.is_published ? "default" : "secondary"} className="text-[10px] shrink-0">
                              {collection.is_published ? "Published" : "Draft"}
                            </Badge>
                          </div>
                          {collection.description && (
                            <p className="text-xs text-muted-foreground line-clamp-2">{collection.description}</p>
                          )}
                          <div className="flex items-center gap-2 flex-wrap pt-1">
                            {collection.category && (
                              <Badge variant="outline" className="text-[10px] border-border/60">{collection.category}</Badge>
                            )}
                            {(collection.subfolder_count ?? 0) > 0 && (
                              <Badge variant="secondary" className="text-[10px]">
                                {collection.subfolder_count} subfolder{collection.subfolder_count !== 1 ? "s" : ""}
                              </Badge>
                            )}
                            <span className="text-[11px] text-muted-foreground">
                              {collection.item_count ?? 0} resource{(collection.item_count ?? 0) !== 1 ? "s" : ""}
                            </span>
                          </div>
                        </div>
                      </div>

                      {user && user.id === collection.owner_id && (
                        <div className="px-4 pb-3 pt-2 border-t border-border/40 flex gap-2 mt-auto" onClick={(e) => e.stopPropagation()}>
                          <Button variant="ghost" size="sm" onClick={() => openEditDialog(collection)} className="text-xs h-7 px-2">
                            <Edit2 className="w-3 h-3 mr-1" /> Edit
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => togglePublish(collection)} className="text-xs h-7 px-2">
                            {collection.is_published ? <EyeOff className="w-3 h-3 mr-1" /> : <Eye className="w-3 h-3 mr-1" />}
                            {collection.is_published ? "Unpublish" : "Publish"}
                          </Button>
                          <Button variant="ghost" size="sm" onClick={() => handleDeleteCollection(collection)} className="text-xs h-7 px-2 text-destructive hover:text-destructive ml-auto">
                            <Trash2 className="w-3 h-3" />
                          </Button>
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              </div>
            )}

            {curatedFolders.length > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold uppercase tracking-wider text-primary flex items-center gap-2">
                    <FolderOpen className="w-4 h-4" /> All Schools &amp; Curated Academic Folders
                  </h2>
                  {institutionsList.length > 0 && (
                    <select
                      value={folderSchoolFilter}
                      onChange={(e) => setFolderSchoolFilter(e.target.value)}
                      className="h-8 rounded-md border border-border bg-secondary/40 px-2.5 text-xs text-foreground"
                    >
                      <option value="all">All Institutions</option>
                      {institutionsList.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.short_code} — {inst.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                  {curatedFolders
                    .filter((folder) => {
                      if (folderSchoolFilter === "all") return true;
                      const inst = institutionsList.find((i) => i.id === folderSchoolFilter);
                      return (
                        folder.institution_id === folderSchoolFilter ||
                        Boolean(
                          inst?.short_code &&
                            folder.institution_tag?.toLowerCase().includes(inst.short_code.toLowerCase())
                        )
                      );
                    })
                    .map((folder) => (
                    <Card
                      key={folder.id}
                      onClick={() => openCollection(folder)}
                      className="glass-card border-primary/30 hover:border-primary/60 transition-colors cursor-pointer p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="w-10 h-10 rounded-xl bg-primary/15 text-primary flex items-center justify-center shrink-0">
                          <FolderOpen className="w-5 h-5" />
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(folder.institution_tag || folder.institution_id) && (
                            <Badge variant="outline" className="text-[10px] border-primary/40 text-primary">
                              {institutionsList.find((i) => i.id === folder.institution_id)?.short_code ||
                                folder.institution_tag}
                            </Badge>
                          )}
                          {(folder.subfolder_count ?? 0) > 0 && (
                            <Badge variant="secondary" className="text-[10px]">
                              {folder.subfolder_count} subfolders
                            </Badge>
                          )}
                        </div>
                      </div>
                      <h3 className="font-bold text-sm text-foreground">{folder.title}</h3>
                      {folder.description && (
                        <p className="text-xs text-muted-foreground line-clamp-2">{folder.description}</p>
                      )}
                      {folder.instruction_note && (
                        <p className="text-[11px] text-amber-600 dark:text-amber-300 font-medium">
                          Note: {folder.instruction_note}
                        </p>
                      )}
                    </Card>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Create/Edit Collection Dialog */}
        <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
          <DialogContent className="max-w-lg bg-background border-border">
            <DialogHeader>
              <DialogTitle>{editingCollection ? "Edit Collection" : "New Collection"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-2">
              <div>
                <Label className="text-xs font-semibold text-muted-foreground">Title *</Label>
                <Input
                  className="mt-1 bg-secondary/40 text-sm"
                  placeholder="e.g. LASUCOM 200 Level Medical Courses"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-muted-foreground">Description</Label>
                <Textarea
                  className="mt-1 bg-secondary/40 text-sm"
                  placeholder="Brief description of what this collection covers..."
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  rows={2}
                />
              </div>
              <div>
                <Label className="text-xs font-semibold text-muted-foreground">Academic Category</Label>
                <Input
                  className="mt-1 bg-secondary/40 text-sm"
                  placeholder="e.g. University, Medicine, Engineering, Pharmacy..."
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
                />
              </div>
              {!formParentId && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <Label className="text-xs font-semibold text-muted-foreground">Institution / School</Label>
                    <select
                      value={formInstitutionId}
                      onChange={(e) => setFormInstitutionId(e.target.value)}
                      className="mt-1 w-full h-9 rounded-md border border-border bg-secondary/40 px-2.5 text-xs text-foreground"
                    >
                      <option value="none">All Universities / General</option>
                      {institutionsList.map((inst) => (
                        <option key={inst.id} value={inst.id}>
                          {inst.short_code} — {inst.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label className="text-xs font-semibold text-muted-foreground">Academic Level (optional)</Label>
                    <Input
                      className="mt-1 h-9 bg-secondary/40 text-xs"
                      placeholder="e.g. 200L, 300L, Final Year"
                      value={formAcademicLevel}
                      onChange={(e) => setFormAcademicLevel(e.target.value)}
                    />
                  </div>
                </div>
              )}
              <div>
                <Label className="text-xs font-semibold text-muted-foreground">General Instruction Note (optional)</Label>
                <Input
                  className="mt-1 bg-secondary/40 text-sm"
                  placeholder="e.g. Advised to use with textbooks and atlas."
                  value={formInstructionNote}
                  onChange={(e) => setFormInstructionNote(e.target.value)}
                />
              </div>

              {/* Cover Image */}
              <div>
                <Label className="text-xs font-semibold text-muted-foreground">Collection Cover Image (Optional)</Label>
                <div className="mt-2 flex items-start gap-3">
                  {coverPreview ? (
                    <div className="relative">
                      <img src={coverPreview} alt="Cover" className="w-16 h-24 object-cover rounded-lg border border-border/60" />
                      <button
                        type="button"
                        onClick={() => {
                          setCoverFile(null);
                          setCoverPreview(null);
                          setRemoveExistingCover(true);
                        }}
                        className="absolute -top-1.5 -right-1.5 bg-destructive text-white rounded-full w-5 h-5 text-xs flex items-center justify-center shadow"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <div className="w-16 h-24 rounded-lg border-2 border-dashed border-border/60 flex items-center justify-center bg-secondary/20">
                      <Upload className="w-5 h-5 text-muted-foreground" />
                    </div>
                  )}
                  <label className="cursor-pointer text-xs text-primary hover:underline mt-2">
                    {coverPreview ? "Replace cover image" : "Upload cover image"}
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) {
                          toast.error("JPG, PNG, or WebP only");
                          return;
                        }
                        if (f.size > 5 * 1024 * 1024) {
                          toast.error("Max 5 MB");
                          return;
                        }
                        setCoverFile(f);
                        setCoverPreview(URL.createObjectURL(f));
                        setRemoveExistingCover(false);
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <div>
                  <Label className="text-xs font-semibold text-foreground">Publish Collection</Label>
                  <p className="text-xs text-muted-foreground">Make this collection visible to other students</p>
                </div>
                <Switch checked={formIsPublished} onCheckedChange={setFormIsPublished} />
              </div>

              <div className="flex gap-3 pt-2">
                <Button variant="outline" className="flex-1 border-border/60 text-xs" onClick={() => setShowCreateDialog(false)}>
                  Cancel
                </Button>
                <Button className="flex-1 bg-primary text-primary-foreground text-xs" onClick={handleSaveCollection} disabled={isSaving}>
                  {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : editingCollection ? "Save Changes" : "Create Collection"}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Add Resources Dialog — Supports Own & Other Publishers' Books, Textbooks & Past Questions */}
        <Dialog open={showAddItemsDialog} onOpenChange={setShowAddItemsDialog}>
          <DialogContent className="max-w-2xl bg-background border-border">
            <DialogHeader>
              <DialogTitle>Add Textbooks &amp; Past Questions to Collection</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 pt-1">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Search textbooks, books, or past questions from any publisher..."
                  className="pl-9 text-xs bg-secondary/40"
                />
              </div>

              <Tabs defaultValue="books" className="space-y-3">
                <TabsList className="grid w-full grid-cols-3 bg-secondary/50">
                  <TabsTrigger value="books" className="text-xs">
                    Textbooks &amp; Books ({availableBooks.length})
                  </TabsTrigger>
                  <TabsTrigger value="pq" className="text-xs">
                    Past Question Packs ({availablePQCollections.length})
                  </TabsTrigger>
                  <TabsTrigger value="submissions" className="text-xs">
                    Community Papers ({availableSubmissions.length})
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="books" className="space-y-2 max-h-80 overflow-y-auto">
                  {availableBooks
                    .filter((b) =>
                      !catalogSearch.trim() ||
                      b.title.toLowerCase().includes(catalogSearch.toLowerCase()) ||
                      (b.category || "").toLowerCase().includes(catalogSearch.toLowerCase())
                    )
                    .map((bk) => {
                      const alreadyAdded = collectionItems.some((it) => it.book_id === bk.id);
                      return (
                        <div key={bk.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-secondary/30 border border-border/40">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {bk.cover_image_url ? (
                              <img src={bk.cover_image_url} alt={bk.title} className="w-10 h-14 object-cover rounded border border-border/50 shrink-0" />
                            ) : (
                              <div className="w-10 h-14 rounded bg-primary/10 flex items-center justify-center shrink-0">
                                <BookOpen className="w-4 h-4 text-primary" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-foreground truncate">{bk.title}</p>
                              <p className="text-xs text-muted-foreground truncate">
                                {bk.category || "Textbook"} · {bk.author_id === user?.id ? "Uploaded by You" : "Library / Other Publisher"}
                              </p>
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant={alreadyAdded ? "secondary" : "outline"}
                            disabled={alreadyAdded}
                            className="text-xs border-border/60 shrink-0"
                            onClick={() => selectedCollection && addItemToCollection(selectedCollection.id, { bookId: bk.id })}
                          >
                            {alreadyAdded ? "Added" : (<><Plus className="w-3 h-3 mr-1" /> Add</>)}
                          </Button>
                        </div>
                      );
                    })}
                </TabsContent>

                <TabsContent value="pq" className="space-y-2 max-h-80 overflow-y-auto">
                  {availablePQCollections
                    .filter((pq) =>
                      !catalogSearch.trim() ||
                      pq.title.toLowerCase().includes(catalogSearch.toLowerCase()) ||
                      (pq.subject || "").toLowerCase().includes(catalogSearch.toLowerCase()) ||
                      (pq.compiler_name || "").toLowerCase().includes(catalogSearch.toLowerCase())
                    )
                    .map((pq) => {
                      const alreadyAdded = collectionItems.some((it) => it.past_question_collection_id === pq.id);
                      return (
                        <div key={pq.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-secondary/30 border border-border/40">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {pq.cover_image_url ? (
                              <img src={pq.cover_image_url} alt={pq.title} className="w-10 h-14 object-cover rounded border border-border/50 shrink-0" />
                            ) : (
                              <div className="w-10 h-14 rounded bg-primary/10 flex items-center justify-center shrink-0">
                                <BookOpen className="w-4 h-4 text-primary" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-foreground truncate">{pq.title}</p>
                              <p className="text-xs text-muted-foreground truncate">
                                {pq.subject} · Compiled by {pq.compiler_name}
                              </p>
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant={alreadyAdded ? "secondary" : "outline"}
                            disabled={alreadyAdded}
                            className="text-xs border-border/60 shrink-0"
                            onClick={() => selectedCollection && addItemToCollection(selectedCollection.id, { pqCollectionId: pq.id })}
                          >
                            {alreadyAdded ? "Added" : (<><Plus className="w-3 h-3 mr-1" /> Add</>)}
                          </Button>
                        </div>
                      );
                    })}
                </TabsContent>

                <TabsContent value="submissions" className="space-y-2 max-h-80 overflow-y-auto">
                  {availableSubmissions
                    .filter((sub) =>
                      !catalogSearch.trim() ||
                      sub.title.toLowerCase().includes(catalogSearch.toLowerCase()) ||
                      (sub.course_title || "").toLowerCase().includes(catalogSearch.toLowerCase())
                    )
                    .map((sub) => {
                      const alreadyAdded = collectionItems.some((it) => it.submission_id === sub.id);
                      return (
                        <div key={sub.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-secondary/30 border border-border/40">
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            {sub.cover_image_url ? (
                              <img src={sub.cover_image_url} alt={sub.title} className="w-10 h-14 object-cover rounded border border-border/50 shrink-0" />
                            ) : (
                              <div className="w-10 h-14 rounded bg-primary/10 flex items-center justify-center shrink-0">
                                <BookOpen className="w-4 h-4 text-primary" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-foreground truncate">{sub.title}</p>
                              <p className="text-xs text-muted-foreground truncate">
                                {sub.institution_name} · {sub.academic_session} · {sub.submitted_by === user?.id ? "By You" : "Other Publisher"}
                              </p>
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant={alreadyAdded ? "secondary" : "outline"}
                            disabled={alreadyAdded}
                            className="text-xs border-border/60 shrink-0"
                            onClick={() => selectedCollection && addItemToCollection(selectedCollection.id, { submissionId: sub.id })}
                          >
                            {alreadyAdded ? "Added" : (<><Plus className="w-3 h-3 mr-1" /> Add</>)}
                          </Button>
                        </div>
                      );
                    })}
                </TabsContent>
              </Tabs>
            </div>
          </DialogContent>
        </Dialog>
      </main>

      <PDFDocumentReader
        collection={readerCollection}
        isOpen={readerOpen}
        isPremium={Boolean(profile?.is_premium)}
        onClose={() => {
          setReaderOpen(false);
          setReaderCollection(null);
        }}
      />
    </div>
  );
}

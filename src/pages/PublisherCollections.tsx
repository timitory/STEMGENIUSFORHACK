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
import {
  Plus, BookOpen, Edit2, Trash2, Upload, Eye, EyeOff, Loader2,
  ArrowLeft, FolderOpen, Package, ArrowUp, ArrowDown, Share2, ExternalLink
} from "lucide-react";

interface PublisherCollection {
  id: string;
  owner_id: string;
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
  owner_name?: string;
}

interface CollectionItem {
  id: string;
  collection_id: string;
  submission_id: string;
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
  };
}

export default function PublisherCollections() {
  const navigate = useNavigate();
  const { collectionId, publisherId } = useParams<{ collectionId?: string; publisherId?: string }>();

  const [user, setUser] = useState<any>(null);
  const [profile, setProfile] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [collections, setCollections] = useState<PublisherCollection[]>([]);
  const [mySubmissions, setMySubmissions] = useState<any[]>([]);
  const [selectedCollection, setSelectedCollection] = useState<PublisherCollection | null>(null);
  const [collectionItems, setCollectionItems] = useState<CollectionItem[]>([]);
  const [publisherProfile, setPublisherProfile] = useState<{ id: string; name: string } | null>(null);

  // Create / Edit dialog state
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingCollection, setEditingCollection] = useState<PublisherCollection | null>(null);
  const [formTitle, setFormTitle] = useState("");
  const [formDescription, setFormDescription] = useState("");
  const [formCategory, setFormCategory] = useState("");
  const [formIsPublished, setFormIsPublished] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreview, setCoverPreview] = useState<string | null>(null);
  const [removeExistingCover, setRemoveExistingCover] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Add items dialog
  const [showAddItemsDialog, setShowAddItemsDialog] = useState(false);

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
        const { data: prof } = await supabase.from("profiles").select("*").eq("id", currentUser.id).maybeSingle();
        if (prof) setProfile(prof);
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
          await fetchCollectionItems(col.id);
          if (currentUser && currentUser.id === col.owner_id) {
            await fetchMySubmissions(currentUser.id);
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
          .order("display_order", { ascending: true });

        if (!currentUser || currentUser.id !== publisherId) {
          query = query.eq("is_published", true);
        }
        const { data } = await query;
        await enrichAndSetCollections(data || []);
        if (currentUser && currentUser.id === publisherId) {
          await fetchMySubmissions(currentUser.id);
        }
      } else {
        // Owner's /my-collections management view
        if (!currentUser) {
          navigate("/auth?returnUrl=/my-collections");
          return;
        }
        setSelectedCollection(null);
        await Promise.all([
          fetchCollections(currentUser.id),
          fetchMySubmissions(currentUser.id),
        ]);
      }
    } finally {
      setLoading(false);
    }
  };

  const enrichAndSetCollections = async (cols: PublisherCollection[]) => {
    if (cols.length === 0) {
      setCollections([]);
      return;
    }
    const colIds = cols.map((c) => c.id);
    const { data: items } = await (supabase as any)
      .from("publisher_collection_items")
      .select("collection_id")
      .in("collection_id", colIds);

    const counts: Record<string, number> = {};
    (items || []).forEach((it: any) => {
      counts[it.collection_id] = (counts[it.collection_id] || 0) + 1;
    });

    setCollections(cols.map((c) => ({ ...c, item_count: counts[c.id] || 0 })));
  };

  const fetchCollections = async (userId: string) => {
    const { data, error } = await (supabase as any)
      .from("publisher_collections")
      .select("*")
      .eq("owner_id", userId)
      .order("display_order", { ascending: true });
    if (!error && data) {
      await enrichAndSetCollections(data);
    }
  };

  const fetchMySubmissions = async (userId: string) => {
    const { data, error } = await (supabase as any)
      .from("user_submitted_collections")
      .select("id, title, institution_name, course_title, course_code, academic_session, cover_image_url, status")
      .eq("submitted_by", userId)
      .in("status", ["approved", "published"])
      .order("created_at", { ascending: false });
    if (!error && data) setMySubmissions(data);
  };

  const fetchCollectionItems = async (colId: string) => {
    const { data, error } = await (supabase as any)
      .from("publisher_collection_items")
      .select("*, user_submitted_collections(id, title, institution_name, course_title, course_code, academic_session, academic_level, cover_image_url, status)")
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

  const openCreateDialog = () => {
    setEditingCollection(null);
    setFormTitle("");
    setFormDescription("");
    setFormCategory("");
    setFormIsPublished(false);
    setCoverFile(null);
    setCoverPreview(null);
    setRemoveExistingCover(false);
    setShowCreateDialog(true);
  };

  const openEditDialog = (collection: PublisherCollection) => {
    setEditingCollection(collection);
    setFormTitle(collection.title);
    setFormDescription(collection.description || "");
    setFormCategory(collection.category || "");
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

      const payload = {
        title: formTitle.trim(),
        description: formDescription.trim() || null,
        category: formCategory.trim() || null,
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
          .insert({ ...payload, owner_id: user.id, display_order: collections.length });
        if (error) throw error;
        toast.success("Collection created!");
      }

      setShowCreateDialog(false);
      await fetchCollections(user.id);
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

  const addItemToCollection = async (colId: string, submissionId: string) => {
    if (collectionItems.some((it) => it.submission_id === submissionId)) {
      toast.info("This resource is already in the collection.");
      return;
    }
    const { error } = await (supabase as any)
      .from("publisher_collection_items")
      .insert({
        collection_id: colId,
        submission_id: submissionId,
        display_order: collectionItems.length,
      });
    if (!error) {
      toast.success("Added to collection!");
      await fetchCollectionItems(colId);
      if (user) await fetchCollections(user.id);
    } else {
      toast.error("Failed to add resource to collection.");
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
    await fetchCollectionItems(collection.id);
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
          <Button
            variant="ghost"
            size="sm"
            onClick={() => (selectedCollection && !collectionId ? setSelectedCollection(null) : navigate("/past-questions/my-submissions"))}
            className="gap-2 text-xs text-muted-foreground hover:text-foreground -ml-2"
          >
            <ArrowLeft className="w-4 h-4" />
            {selectedCollection && !collectionId ? "All Collections" : "Back to My Submissions"}
          </Button>

          {!selectedCollection && !publisherId && (
            <Button onClick={openCreateDialog} className="bg-primary hover:bg-primary/90 text-primary-foreground gap-2 text-xs">
              <Plus className="w-4 h-4" /> New Collection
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

            {collectionItems.length === 0 ? (
              <Card className="p-10 glass-card border-border/60 text-center">
                <Package className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                <p className="text-sm text-muted-foreground">No resources in this collection yet.</p>
                {isOwner && (
                  <Button size="sm" onClick={() => setShowAddItemsDialog(true)} className="mt-3 bg-primary text-primary-foreground text-xs">
                    Add Resources
                  </Button>
                )}
              </Card>
            ) : (
              <div className="space-y-3">
                {collectionItems.map((item, idx) => {
                  const sub = item.user_submitted_collections;
                  return (
                    <Card key={item.id} className="p-4 glass-card border-border/60 flex items-center gap-4">
                      {sub?.cover_image_url ? (
                        <img
                          src={sub.cover_image_url}
                          alt={sub.title}
                          className="w-12 h-16 object-cover rounded-lg border border-border/60 shrink-0"
                        />
                      ) : (
                        <div className="w-12 h-16 rounded-lg bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0">
                          <BookOpen className="w-5 h-5 text-primary/70" />
                        </div>
                      )}

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-mono text-muted-foreground">#{idx + 1}</span>
                          <p className="font-semibold text-sm text-foreground truncate">{sub?.title || "Resource"}</p>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          {sub?.institution_name}
                          {sub?.course_code ? ` · ${sub.course_code}` : ""}
                          {sub?.academic_level ? ` · ${sub.academic_level}` : ""}
                          {sub?.academic_session ? ` · ${sub.academic_session}` : ""}
                        </p>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => navigate("/past-questions/university")}
                          className="text-xs gap-1"
                          title="Open in Library"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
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
            )}
          </div>
        ) : collections.length === 0 ? (
          <Card className="p-12 glass-card border-border/60 text-center">
            <FolderOpen className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="font-bold text-lg text-foreground mb-2">No Collections Yet</h3>
            <p className="text-sm text-muted-foreground mb-4">
              {publisherProfile
                ? "This publisher has not published any collections yet."
                : "Create a collection to group your past question compilations by course, level, or exam series."}
            </p>
            {!publisherProfile && (
              <Button onClick={openCreateDialog} className="bg-primary text-primary-foreground text-sm gap-2">
                <Plus className="w-4 h-4" /> Create First Collection
              </Button>
            )}
          </Card>
        ) : (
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
                  placeholder="e.g. University, JAMB, WAEC, Medical Series..."
                  value={formCategory}
                  onChange={(e) => setFormCategory(e.target.value)}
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

        {/* Add Resources Dialog */}
        <Dialog open={showAddItemsDialog} onOpenChange={setShowAddItemsDialog}>
          <DialogContent className="max-w-lg bg-background border-border">
            <DialogHeader>
              <DialogTitle>Add Your Resources to Collection</DialogTitle>
            </DialogHeader>
            <div className="space-y-3 max-h-96 overflow-y-auto pt-2">
              {mySubmissions.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  No approved or published submissions found yet. Submit past questions first.
                </p>
              ) : (
                mySubmissions.map((sub) => {
                  const alreadyAdded = collectionItems.some((it) => it.submission_id === sub.id);
                  return (
                    <div key={sub.id} className="flex items-center justify-between gap-3 p-3 rounded-lg bg-secondary/30 border border-border/40">
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-foreground truncate">{sub.title}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {sub.institution_name} · {sub.academic_session}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant={alreadyAdded ? "secondary" : "outline"}
                        disabled={alreadyAdded}
                        className="text-xs border-border/60 shrink-0"
                        onClick={() => selectedCollection && addItemToCollection(selectedCollection.id, sub.id)}
                      >
                        {alreadyAdded ? "Added" : (<><Plus className="w-3 h-3 mr-1" /> Add</>)}
                      </Button>
                    </div>
                  );
                })
              )}
            </div>
          </DialogContent>
        </Dialog>
      </main>
    </div>
  );
}

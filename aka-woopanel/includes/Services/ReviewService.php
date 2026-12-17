<?php
/**
 * Product Reviews & Pre-Sale Q&A Hub Service.
 *
 * Manages WooCommerce product comments/reviews, official store replies,
 * moderation status changes, pinned Q&A flags (`_aka_is_pinned_qa`), and
 * safe frontend rendering of pinned Q&As on single product pages.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class ReviewService {

	private JalaliService $jalali;

	public function __construct( JalaliService $jalali ) {
		$this->jalali = $jalali;
	}

	/**
	 * Hook frontend display of pinned buyer Q&As on single WooCommerce product pages.
	 */
	public function register_frontend_hooks(): void {
		add_action( 'woocommerce_after_single_product_summary', array( $this, 'render_pinned_qa_section' ), 15 );
	}

	/**
	 * Paginated list of product reviews and pre-sale questions with ratings, replies, and pin flags.
	 *
	 * @param array<string, mixed> $filters Query filters.
	 * @return array<string, mixed>
	 */
	public function list_reviews( array $filters ): array {
		$page        = max( 1, (int) ( $filters['page'] ?? 1 ) );
		$per_page    = min( 100, max( 1, (int) ( $filters['per_page'] ?? 20 ) ) );
		$status      = sanitize_key( (string) ( $filters['status'] ?? 'all' ) );
		$product_id  = absint( $filters['product_id'] ?? 0 );
		$rating      = absint( $filters['rating'] ?? 0 );
		$pinned_only = in_array( strtolower( (string) ( $filters['pinned_only'] ?? '' ) ), array( '1', 'true', 'yes' ), true );
		$search      = sanitize_text_field( (string) ( $filters['search'] ?? '' ) );

		$wp_status = match ( $status ) {
			'approved', 'approve' => 'approve',
			'hold', 'unapprove'   => 'hold',
			'spam'                => 'spam',
			'trash'               => 'trash',
			default               => 'all',
		};

		$base_args = array(
			'post_type' => 'product',
			'parent'    => 0,
			'status'    => $wp_status,
			'orderby'   => 'comment_date_gmt',
			'order'     => 'DESC',
		);

		if ( $product_id > 0 ) {
			$base_args['post_id'] = $product_id;
		}
		if ( '' !== $search ) {
			$base_args['search'] = $search;
		}

		$meta_query = array();
		if ( $rating >= 1 && $rating <= 5 ) {
			$meta_query[] = array(
				'key'   => 'rating',
				'value' => (string) $rating,
			);
		}
		if ( $pinned_only ) {
			$meta_query[] = array(
				'key'   => AKA_WOOPANEL_PINNED_QA_META_KEY,
				'value' => '1',
			);
		}
		if ( ! empty( $meta_query ) ) {
			$base_args['meta_query'] = $meta_query;
		}

		$count_args          = $base_args;
		$count_args['count'] = true;
		$total               = (int) get_comments( $count_args );
		$total_pages         = max( 1, (int) ceil( $total / $per_page ) );

		$query_args           = $base_args;
		$query_args['number'] = $per_page;
		$query_args['offset'] = ( $page - 1 ) * $per_page;

		/** @var array<int, \WP_Comment> $comments */
		$comments = get_comments( $query_args );
		$items    = array();

		foreach ( $comments as $comment ) {
			if ( $comment instanceof \WP_Comment ) {
				$items[] = $this->serialize_review( $comment );
			}
		}

		return array(
			'items'       => $items,
			'total'       => $total,
			'page'        => $page,
			'per_page'    => $per_page,
			'total_pages' => $total_pages,
			'counts'      => array(
				'approved'  => (int) get_comments( array( 'post_type' => 'product', 'parent' => 0, 'status' => 'approve', 'count' => true ) ),
				'hold'      => (int) get_comments( array( 'post_type' => 'product', 'parent' => 0, 'status' => 'hold', 'count' => true ) ),
				'spam'      => (int) get_comments( array( 'post_type' => 'product', 'parent' => 0, 'status' => 'spam', 'count' => true ) ),
				'pinned_qa' => (int) get_comments(
					array(
						'post_type'  => 'product',
						'parent'     => 0,
						'status'     => 'approve',
						'count'      => true,
						'meta_key'   => AKA_WOOPANEL_PINNED_QA_META_KEY,
						'meta_value' => '1',
					)
				),
			),
		);
	}

	/**
	 * Post an official store reply to a product review/question and optionally approve parent.
	 *
	 * @return array<string, mixed>|\WP_Error
	 */
	public function reply_review( int $comment_id, string $reply_content, bool $approve_parent = true ): array|\WP_Error {
		$parent = get_comment( $comment_id );
		if ( ! $parent instanceof \WP_Comment || 'product' !== get_post_type( (int) $parent->comment_post_ID ) ) {
			return new \WP_Error(
				'aka_review_not_found',
				__( 'دیدگاه یا پرسش مورد نظر یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		$clean_content = trim( wp_kses_post( $reply_content ) );
		if ( '' === $clean_content ) {
			return new \WP_Error(
				'aka_empty_reply',
				__( 'متن پاسخ فروشگاه نمی‌تواند خالی باشد.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$current_user = wp_get_current_user();
		$reply_id     = wp_insert_comment(
			array(
				'comment_post_ID'      => (int) $parent->comment_post_ID,
				'comment_author'       => $current_user->display_name ?: get_bloginfo( 'name' ),
				'comment_author_email' => $current_user->user_email ?: (string) get_option( 'admin_email' ),
				'comment_author_url'   => home_url( '/' ),
				'comment_content'      => $clean_content,
				'comment_parent'       => $comment_id,
				'user_id'              => $current_user->ID,
				'comment_approved'     => 1,
				'comment_type'         => 'comment',
			)
		);

		if ( ! $reply_id ) {
			return new \WP_Error(
				'aka_reply_failed',
				__( 'خطا در ثبت پاسخ فروشگاه.', 'aka-woopanel' ),
				array( 'status' => 500 )
			);
		}

		update_comment_meta( (int) $reply_id, '_aka_is_official_reply', '1' );

		if ( $approve_parent && '1' !== (string) $parent->comment_approved ) {
			wp_set_comment_status( $comment_id, 'approve' );
		}

		$refreshed_parent = get_comment( $comment_id );
		$reply_comment    = get_comment( (int) $reply_id );

		return array(
			'reply_id'        => (int) $reply_id,
			'parent_id'       => $comment_id,
			'parent_approved' => $approve_parent,
			'reply'           => $reply_comment instanceof \WP_Comment ? $this->serialize_reply( $reply_comment ) : null,
			'review'          => $refreshed_parent instanceof \WP_Comment ? $this->serialize_review( $refreshed_parent ) : null,
		);
	}

	/**
	 * Update moderation status (`approved`, `hold`, `spam`, `trash`) and/or toggle `_aka_is_pinned_qa`.
	 *
	 * @return array<string, mixed>|\WP_Error
	 */
	public function update_review_status( int $comment_id, ?string $status = null, ?bool $is_pinned_qa = null ): array|\WP_Error {
		$comment = get_comment( $comment_id );
		if ( ! $comment instanceof \WP_Comment || 'product' !== get_post_type( (int) $comment->comment_post_ID ) ) {
			return new \WP_Error(
				'aka_review_not_found',
				__( 'دیدگاه یا پرسش مورد نظر یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		if ( null === $status && null === $is_pinned_qa ) {
			return new \WP_Error(
				'aka_empty_review_update',
				__( 'ارسال وضعیت جدید (status) یا وضعیت سنجاق پرسش و پاسخ (_aka_is_pinned_qa) الزامی است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		if ( null !== $status && '' !== $status ) {
			$clean_status = sanitize_key( $status );
			$wp_status    = match ( $clean_status ) {
				'approved', 'approve'   => 'approve',
				'hold', 'unapprove'     => 'hold',
				'spam'                  => 'spam',
				'trash'                 => 'trash',
				default                 => '',
			};

			if ( '' === $wp_status ) {
				return new \WP_Error(
					'aka_invalid_review_status',
					__( 'وضعیت دیدگاه نامعتبر است. مقادیر مجاز: approved, hold, spam, trash', 'aka-woopanel' ),
					array( 'status' => 400 )
				);
			}

			wp_set_comment_status( $comment_id, $wp_status );
		}

		if ( null !== $is_pinned_qa ) {
			if ( $is_pinned_qa ) {
				update_comment_meta( $comment_id, AKA_WOOPANEL_PINNED_QA_META_KEY, '1' );
			} else {
				delete_comment_meta( $comment_id, AKA_WOOPANEL_PINNED_QA_META_KEY );
			}
		}

		$refreshed = get_comment( $comment_id );
		return $refreshed instanceof \WP_Comment
			? $this->serialize_review( $refreshed )
			: array(
				'id'                            => $comment_id,
				'status'                        => $status,
				AKA_WOOPANEL_PINNED_QA_META_KEY => (bool) $is_pinned_qa,
			);
	}

	/**
	 * Render pinned Q&As safely on the single WooCommerce product page under
	 * "پرسش و پاسخ‌های منتخب خریداران".
	 */
	public function render_pinned_qa_section(): void {
		if ( ! is_product() ) {
			return;
		}

		global $product;
		if ( ! $product instanceof \WC_Product ) {
			return;
		}

		/** @var array<int, \WP_Comment> $pinned_comments */
		$pinned_comments = get_comments(
			array(
				'post_id'    => $product->get_id(),
				'parent'     => 0,
				'status'     => 'approve',
				'orderby'    => 'comment_date_gmt',
				'order'      => 'DESC',
				'number'     => 10,
				'meta_key'   => AKA_WOOPANEL_PINNED_QA_META_KEY,
				'meta_value' => '1',
			)
		);

		if ( empty( $pinned_comments ) ) {
			return;
		}

		echo '<section class="aka-pinned-qa-section" dir="rtl" style="margin:2rem 0;padding:1.5rem;border:1px solid #e5e7eb;border-radius:12px;background:#f9fafb;">';
		echo '<h2 class="aka-pinned-qa-heading" style="margin:0 0 1rem;font-size:1.25rem;font-weight:700;">' . esc_html__( 'پرسش و پاسخ‌های منتخب خریداران', 'aka-woopanel' ) . '</h2>';
		echo '<div class="aka-pinned-qa-list" style="display:grid;gap:1rem;">';

		foreach ( $pinned_comments as $question ) {
			$replies = get_comments(
				array(
					'post_id' => $product->get_id(),
					'parent'  => (int) $question->comment_ID,
					'status'  => 'approve',
					'orderby' => 'comment_date_gmt',
					'order'   => 'ASC',
				)
			);

			echo '<article class="aka-pinned-qa-item" style="padding:1rem;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;">';
			echo '<div class="aka-pinned-qa-question" style="font-weight:600;margin-bottom:0.5rem;">';
			echo '<span>' . esc_html__( 'پرسش:', 'aka-woopanel' ) . ' </span>';
			echo '<span>' . esc_html( wp_strip_all_tags( (string) $question->comment_content ) ) . '</span>';
			echo '</div>';
			echo '<div class="aka-pinned-qa-meta" style="font-size:0.8125rem;color:#6b7280;margin-bottom:0.5rem;">';
			echo esc_html( (string) $question->comment_author ) . ' — ' . esc_html( $this->jalali->format_date( (string) $question->comment_date ) );
			echo '</div>';

			if ( ! empty( $replies ) ) {
				foreach ( $replies as $reply ) {
					echo '<div class="aka-pinned-qa-answer" style="margin-top:0.5rem;padding:0.75rem;background:#ecfdf5;border-right:3px solid #10b981;border-radius:6px;font-size:0.9375rem;">';
					echo '<strong>' . esc_html__( 'پاسخ فروشگاه:', 'aka-woopanel' ) . ' </strong>';
					echo esc_html( wp_strip_all_tags( (string) $reply->comment_content ) );
					echo '</div>';
				}
			}

			echo '</article>';
		}

		echo '</div>';
		echo '</section>';
	}

	/**
	 * Serialize a top-level product review/question along with its store replies.
	 *
	 * @return array<string, mixed>
	 */
	private function serialize_review( \WP_Comment $comment ): array {
		$cid        = (int) $comment->comment_ID;
		$product_id = (int) $comment->comment_post_ID;
		$product    = wc_get_product( $product_id );
		$rating_raw = get_comment_meta( $cid, 'rating', true );
		$pinned_raw = (string) get_comment_meta( $cid, AKA_WOOPANEL_PINNED_QA_META_KEY, true );
		$verified   = '1' === (string) get_comment_meta( $cid, 'verified', true );

		$raw_replies = get_comments(
			array(
				'parent'  => $cid,
				'status'  => 'all',
				'orderby' => 'comment_date_gmt',
				'order'   => 'ASC',
			)
		);

		$replies = array();
		foreach ( $raw_replies as $reply ) {
			if ( $reply instanceof \WP_Comment ) {
				$replies[] = $this->serialize_reply( $reply );
			}
		}

		$normalized_status = match ( (string) $comment->comment_approved ) {
			'1', 'approve' => 'approved',
			'0', 'hold'    => 'hold',
			'spam'         => 'spam',
			'trash'        => 'trash',
			default        => (string) $comment->comment_approved,
		};

		$image_id = $product ? (int) $product->get_image_id() : 0;

		return array(
			'id'                            => $cid,
			'product_id'                    => $product_id,
			'product_name'                  => $product ? $product->get_name() : get_the_title( $product_id ),
			'product_sku'                   => $product ? (string) $product->get_sku() : '',
			'product_image_url'             => $image_id ? (string) wp_get_attachment_image_url( $image_id, 'thumbnail' ) : '',
			'author_name'                   => (string) $comment->comment_author,
			'author_email'                  => (string) $comment->comment_author_email,
			'user_id'                       => (int) $comment->user_id,
			'content'                       => wp_strip_all_tags( (string) $comment->comment_content ),
			'rating'                        => is_numeric( $rating_raw ) ? (int) $rating_raw : null,
			'verified_owner'                => $verified,
			'status'                        => $normalized_status,
			AKA_WOOPANEL_PINNED_QA_META_KEY => '1' === $pinned_raw,
			'date_created'                  => (string) $comment->comment_date,
			'jalali_date'                   => $this->jalali->format_date( (string) $comment->comment_date, true ),
			'replies'                       => $replies,
			'has_reply'                     => ! empty( $replies ),
		);
	}

	/**
	 * Serialize a single reply comment.
	 *
	 * @return array<string, mixed>
	 */
	private function serialize_reply( \WP_Comment $reply ): array {
		$rid = (int) $reply->comment_ID;
		return array(
			'id'                => $rid,
			'author_name'       => (string) $reply->comment_author,
			'user_id'           => (int) $reply->user_id,
			'content'           => wp_strip_all_tags( (string) $reply->comment_content ),
			'is_official_reply' => '1' === (string) get_comment_meta( $rid, '_aka_is_official_reply', true ),
			'date_created'      => (string) $reply->comment_date,
			'jalali_date'       => $this->jalali->format_date( (string) $reply->comment_date, true ),
		);
	}
}
